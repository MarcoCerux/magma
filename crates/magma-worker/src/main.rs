//! `magma-worker`: Nodo Worker GPU di Magma (`magma.crypto`).
//!
//! Modalità supportate:
//! - Default (senza `--daemon`): legge telemetria live GPU, stampa Passaporto Hardware + demo HITL/10 USDt.
//! - `--daemon --bind 127.0.0.1:7800 --connect http://127.0.0.1:7700`:
//!   1. Auto-scopre la GPU NVIDIA locale e invia il Passaporto Hardware al Trust Network Node
//!      (firmato EIP-191 con nonce monotono, `transport_mode` e `hardware_fingerprint` quando `MAGMA_FF_MULTI_WORKER_P2P=true`).
//!   2. Si mette in ascolto HTTP (`POST /claim`, `POST /infer`, `POST /finish`) usando SOLO la propria
//!      chiave Worker (`WORKER_PK`) su Anvil e il proprio motore locale Tether QVAC (`:11435`).

use std::collections::HashMap;
use std::env;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use magma_core::models::{builtin_qvac_catalog, CapabilityProfile};
use magma_core::net_http::{
    extract_json_string, extract_json_u64, http_post_json, json_escape, read_http_request,
    write_http_json,
};
use magma_core::p2p::{compute_hardware_fingerprint, SignedHeartbeat, TransportKind};
use magma_core::policy::{evaluate_offer, HardwareSnapshot, HitlPolicy, PreflightDecision, TaskOffer};
use magma_core::task::Task;
use magma_core::tokenomics::{
    format_usdt, FeeSplitBps, PayoutBreakdown, TrustTier, MICRO_USDT_PER_UNIT,
};
use magma_core::updater::{evaluate_update_decision, ReleaseManifest, UpdateDecision};
use magma_ledger::{CastLedger, LocalDevAccounts};
use magma_qvac::{ComputeBackend, QvacHttpBackend};
use magma_telemetry::read_nvidia_snapshot;

struct WorkerDaemonState {
    worker_addr: String,
    worker_pk: String,
    ledger: Option<CastLedger>,
    qvac: QvacHttpBackend,
    policy: HitlPolicy,
    transcripts: Mutex<HashMap<u64, String>>,
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.iter().any(|a| a == "--check-update") {
        run_check_update();
        return;
    }
    if args.iter().any(|a| a == "--daemon") {
        run_daemon_mode(&args);
        return;
    }
    run_standalone_demo(&args);
}

fn build_check_update_report(
    current_version: &str,
    channel: &str,
    updater_enabled: bool,
    manifest: Option<&ReleaseManifest>,
) -> (UpdateDecision, String) {
    let decision = match manifest {
        Some(m) => {
            // Senza verifica firma/hash esterna in modalità offline pura, considera sig/sha non verificati
            // a meno che non si tratti della stessa versione già installata
            evaluate_update_decision(current_version, m, false, false, updater_enabled)
        }
        None => {
            let local_placeholder = ReleaseManifest {
                version: current_version.to_string(),
                channel: channel.to_string(),
                platform: std::env::consts::OS.to_string(),
                artifact_name: "magma-worker".to_string(),
                sha256: "0".repeat(64),
                url: String::new(),
                signature: String::new(),
            };
            evaluate_update_decision(
                current_version,
                &local_placeholder,
                true,
                true,
                updater_enabled,
            )
        }
    };

    let status_label = match &decision {
        UpdateDecision::Disabled => "Disabled".to_string(),
        UpdateDecision::UpToDate => "UpToDate".to_string(),
        UpdateDecision::ReadyToApply { target_version } => {
            format!("ReadyToApply({target_version})")
        }
        UpdateDecision::Rejected { reason } => format!("Rejected({reason})"),
    };

    let report = format!(
        "{{\"current_version\":\"{}\",\"channel\":\"{}\",\"updater_enabled\":{},\"decision\":\"{}\"}}",
        json_escape(current_version),
        json_escape(channel),
        updater_enabled,
        json_escape(&status_label)
    );
    (decision, report)
}

fn run_check_update() {
    let current_version = env::var("MAGMA_VERSION")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("v{}", env!("CARGO_PKG_VERSION")));
    let channel = env::var("MAGMA_UPDATE_CHANNEL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "pilot".to_string());
    let updater_enabled = env_flag_enabled("MAGMA_FF_SIGNED_RELEASE_UPDATER");

    let local_manifest = env::var("MAGMA_RELEASE_MANIFEST_PATH")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| ReleaseManifest::from_json(&raw).ok());

    let (_decision, report_json) = build_check_update_report(
        &current_version,
        &channel,
        updater_enabled,
        local_manifest.as_ref(),
    );
    println!("{report_json}");
}

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn env_flag_enabled(key: &str) -> bool {
    env::var(key)
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
        .unwrap_or(false)
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn resolve_cast_bin() -> PathBuf {
    if let Ok(bin) = env::var("MAGMA_CAST_BIN") {
        if !bin.trim().is_empty() {
            return PathBuf::from(bin);
        }
    }
    let local = PathBuf::from(r".tools\foundry\cast.exe");
    if local.exists() {
        local
    } else {
        PathBuf::from("cast")
    }
}

fn build_optional_ledger() -> Option<CastLedger> {
    let usdt = env::var("MAGMA_USDT_ADDR").ok().filter(|s| !s.is_empty())?;
    let escrow = env::var("MAGMA_ESCROW_ADDR").ok().filter(|s| !s.is_empty())?;
    let rpc = env::var("MAGMA_RPC_URL").unwrap_or_else(|_| "http://127.0.0.1:8545".into());
    Some(CastLedger::new(resolve_cast_bin(), rpc, usdt, escrow))
}

fn build_cast_signer() -> CastLedger {
    CastLedger::new(resolve_cast_bin(), "http://127.0.0.1:8545", "0x0", "0x0")
}

fn resolve_transport(worker_addr: &str) -> TransportKind {
    let relay_url = env::var("MAGMA_RELAY_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    match relay_url {
        Some(url) => {
            let peer_id = env::var("MAGMA_PEER_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    let suffix: String = worker_addr
                        .chars()
                        .rev()
                        .take(8)
                        .collect::<String>()
                        .chars()
                        .rev()
                        .collect();
                    format!("magma-peer-{}", suffix.to_lowercase())
                });
            TransportKind::HolepunchRelay {
                relay_url: url,
                peer_id,
            }
        }
        None => TransportKind::DirectHttp,
    }
}

fn resolve_hardware_fingerprint(hw: &HardwareSnapshot) -> String {
    if let Ok(fp) = env::var("MAGMA_HARDWARE_FINGERPRINT") {
        if !fp.trim().is_empty() {
            return fp.trim().to_string();
        }
    }
    let host_tag = env::var("COMPUTERNAME")
        .or_else(|_| env::var("HOSTNAME"))
        .unwrap_or_else(|_| "local-worker".to_string());
    compute_hardware_fingerprint(&hw.gpu_name, hw.vram_total_mib, &host_tag)
}

fn build_signed_heartbeat_json(
    hw: &HardwareSnapshot,
    passport: &CapabilityProfile,
    worker_addr: &str,
    worker_pk: &str,
    endpoint: &str,
    transport: &TransportKind,
    hardware_fingerprint: &str,
    nonce: u64,
    signer: &CastLedger,
) -> Result<String, String> {
    let max_class = passport
        .max_supported_class
        .map(|c| format!("{c:?}"))
        .unwrap_or_else(|| "None".into());

    let mut hb = SignedHeartbeat {
        worker: worker_addr.to_string(),
        endpoint: endpoint.to_string(),
        gpu: hw.gpu_name.clone(),
        vram_total_mib: hw.vram_total_mib.min(u32::MAX as u64) as u32,
        vram_free_mib: hw.vram_free_mib.min(u32::MAX as u64) as u32,
        temp_c: hw.gpu_temp_celsius.min(u8::MAX as u32) as u8,
        ac_power: hw.on_ac_power,
        tok_per_sec: hw.local_throughput_units_per_sec as f32,
        eligible_models: passport.eligible_models.clone(),
        hardware_fingerprint: hardware_fingerprint.to_string(),
        timestamp_secs: now_unix_secs(),
        nonce,
        transport: transport.clone(),
        signature: String::new(),
    };

    let canonical = hb.canonical_message();
    hb.signature = signer
        .sign_heartbeat_payload(worker_pk, &canonical)
        .map_err(|e| e.to_string())?;
    Ok(hb.to_wire_json(&max_class))
}

fn run_daemon_mode(args: &[String]) {
    let bind_addr = arg_value(args, "--bind").unwrap_or_else(|| "127.0.0.1:7800".into());
    let endpoint = format!("http://{bind_addr}");
    let trust_url = arg_value(args, "--connect")
        .or_else(|| env::var("MAGMA_TRUST_URL").ok())
        .unwrap_or_else(|| "http://127.0.0.1:7700".into());
    let qvac_url = env::var("MAGMA_QVAC_URL").unwrap_or_else(|_| "http://127.0.0.1:11435".into());
    let p2p_enabled = env_flag_enabled("MAGMA_FF_MULTI_WORKER_P2P");

    let hw = read_nvidia_snapshot(50.0).expect("Lettura nvidia-smi fallita");
    let policy = HitlPolicy::default();
    let catalog = builtin_qvac_catalog();
    let passport =
        CapabilityProfile::discover_from_hardware(&hw, policy.max_start_temp_celsius, &catalog);

    let worker_addr = env::var("MAGMA_WORKER_ADDR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| LocalDevAccounts::WORKER_ADDR.to_string());
    let worker_pk = env::var("MAGMA_WORKER_PK")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| LocalDevAccounts::WORKER_PK.to_string());

    let transport = resolve_transport(&worker_addr);
    let hardware_fingerprint = resolve_hardware_fingerprint(&hw);
    let signer = build_cast_signer();
    let nonce_counter = Arc::new(AtomicU64::new(1));

    let heartbeat_json = if p2p_enabled {
        let initial_nonce = nonce_counter.fetch_add(1, Ordering::SeqCst);
        match build_signed_heartbeat_json(
            &hw,
            &passport,
            &worker_addr,
            &worker_pk,
            &endpoint,
            &transport,
            &hardware_fingerprint,
            initial_nonce,
            &signer,
        ) {
            Ok(json) => json,
            Err(err) => {
                eprintln!("[WORKER] Errore firma EIP-191 heartbeat iniziale: {err}");
                passport.to_network_feedback_json_with_endpoint(&worker_addr, &endpoint)
            }
        }
    } else {
        passport.to_network_feedback_json_with_endpoint(&worker_addr, &endpoint)
    };

    println!("==================================================================");
    println!("  MAGMA WORKER DAEMON  |  {endpoint}");
    println!(
        "  GPU: {} ({} MiB liberi, {}°C)",
        hw.gpu_name, hw.vram_free_mib, hw.gpu_temp_celsius
    );
    println!("  Wallet Worker: {worker_addr}");
    println!("  QVAC locale  : {qvac_url}");
    if p2p_enabled {
        println!(
            "  P2P Mode     : ATTIVO (EIP-191 | transport={} | fp={hardware_fingerprint})",
            transport.as_wire_str()
        );
    }
    println!("==================================================================");

    // Invia il Passaporto Hardware iniziale al Trust Network Node + thread heartbeat ogni 5 secondi
    let hb_url = format!("{}/heartbeat", trust_url.trim_end_matches('/'));
    match http_post_json(&hb_url, &heartbeat_json) {
        Ok(resp) => println!(
            "[WORKER] Heartbeat registrato sul Trust Node ({hb_url}): {}",
            resp.body
        ),
        Err(err) => eprintln!("[WORKER] Avviso: Trust Node non ancora raggiungibile ({err})"),
    }

    let bg_hb_url = hb_url.clone();
    let bg_worker_addr = worker_addr.clone();
    let bg_worker_pk = worker_pk.clone();
    let bg_endpoint = endpoint.clone();
    let bg_max_temp = policy.max_start_temp_celsius;
    let bg_transport = transport;
    let bg_fp = hardware_fingerprint;
    let bg_nonce = Arc::clone(&nonce_counter);
    let bg_signer = signer;
    thread::spawn(move || {
        let cat = builtin_qvac_catalog();
        loop {
            thread::sleep(Duration::from_secs(5));
            if let Ok(live_hw) = read_nvidia_snapshot(50.0) {
                let live_pass =
                    CapabilityProfile::discover_from_hardware(&live_hw, bg_max_temp, &cat);
                let json = if p2p_enabled {
                    let next_nonce = bg_nonce.fetch_add(1, Ordering::SeqCst);
                    match build_signed_heartbeat_json(
                        &live_hw,
                        &live_pass,
                        &bg_worker_addr,
                        &bg_worker_pk,
                        &bg_endpoint,
                        &bg_transport,
                        &bg_fp,
                        next_nonce,
                        &bg_signer,
                    ) {
                        Ok(signed) => signed,
                        Err(err) => {
                            eprintln!("[WORKER] Errore firma EIP-191 heartbeat periodico: {err}");
                            continue;
                        }
                    }
                } else {
                    live_pass.to_network_feedback_json_with_endpoint(&bg_worker_addr, &bg_endpoint)
                };
                let _ = http_post_json(&bg_hb_url, &json);
            }
        }
    });

    let state = Arc::new(WorkerDaemonState {
        worker_addr,
        worker_pk,
        ledger: build_optional_ledger(),
        qvac: QvacHttpBackend::new(qvac_url),
        policy,
        transcripts: Mutex::new(HashMap::new()),
    });

    let listener = TcpListener::bind(&bind_addr).expect("Impossibile avviare Worker TcpListener");
    println!("[WORKER] In ascolto per cottimi su {endpoint} (/health, /claim, /infer, /finish)\n");

    for stream in listener.incoming() {
        if let Ok(stream) = stream {
            let st = Arc::clone(&state);
            thread::spawn(move || handle_worker_http(stream, st));
        }
    }
}

fn handle_worker_http(mut stream: TcpStream, state: Arc<WorkerDaemonState>) {
    let (method, path, body) = match read_http_request(&mut stream) {
        Ok(v) => v,
        Err(_) => return,
    };

    match (method.as_str(), path.as_str()) {
        ("GET", "/health") => {
            let temp = read_nvidia_snapshot(50.0)
                .map(|s| s.gpu_temp_celsius)
                .unwrap_or(0);
            write_http_json(
                &mut stream,
                "200 OK",
                &format!(
                    "{{\"status\":\"ok\",\"worker\":\"{}\",\"gpu_temp_c\":{temp}}}",
                    state.worker_addr
                ),
            );
        }
        ("POST", "/claim") => {
            let task_id = extract_json_u64(&body, "task_id").unwrap_or(0);
            let model_name = extract_json_string(&body, "model")
                .unwrap_or_else(|| "QWEN3_600M_INST_Q4".into());

            // Pre-Flight live reale prima di accettare il cottimo!
            let hw = match read_nvidia_snapshot(50.0) {
                Ok(s) => s,
                Err(e) => {
                    write_http_json(
                        &mut stream,
                        "500 Internal Server Error",
                        &format!(
                            "{{\"claimed\":false,\"error\":\"{}\"}}",
                            json_escape(&e.to_string())
                        ),
                    );
                    return;
                }
            };

            let offer = TaskOffer {
                task_id,
                network_name: "Magma Verified Alpha".into(),
                tier: TrustTier::Verified,
                model_name: model_name.clone(),
                required_vram_mib: 1_200,
                work_units: 50_000, // ~20 min slot -> Auto-Accept HITL
                lease_duration_secs: 3_600,
                net_worker_reward_micro_usdt: 8 * MICRO_USDT_PER_UNIT,
                is_bounty: false,
            };

            match evaluate_offer(&hw, &offer, &state.policy) {
                PreflightDecision::AutoAccept {
                    estimated_minutes, ..
                } => {
                    println!(
                        "[WORKER] Pre-Flight OK (GPU {}°C, VRAM {} MiB) -> HITL AUTO-ACCEPT Cottimo #{task_id} (~{estimated_minutes} min, {model_name})",
                        hw.gpu_temp_celsius, hw.vram_free_mib
                    );
                }
                PreflightDecision::AskHuman { reason, .. } => {
                    println!(
                        "[WORKER] HITL policy AskHuman ({reason}) -> confermato per demo."
                    );
                }
                PreflightDecision::Reject { reason } => {
                    println!("[WORKER] Pre-Flight REJECT Cottimo #{task_id}: {reason}");
                    write_http_json(
                        &mut stream,
                        "503 Service Unavailable",
                        &format!("{{\"claimed\":false,\"reason\":\"{}\"}}", json_escape(&reason)),
                    );
                    return;
                }
            }

            let tx_claim = if let Some(ledger) = &state.ledger {
                match ledger.claim_task(&state.worker_pk, task_id) {
                    Ok(tx) => {
                        println!("[WORKER] On-Chain claimTask(#{task_id}) firmato | tx: {tx}");
                        tx
                    }
                    Err(e) => {
                        write_http_json(
                            &mut stream,
                            "500 Internal Server Error",
                            &format!(
                                "{{\"claimed\":false,\"error\":\"{}\"}}",
                                json_escape(&e.to_string())
                            ),
                        );
                        return;
                    }
                }
            } else {
                "offchain-simulated".into()
            };

            state
                .transcripts
                .lock()
                .unwrap()
                .insert(task_id, String::new());
            write_http_json(
                &mut stream,
                "200 OK",
                &format!(
                    "{{\"claimed\":true,\"task_id\":{task_id},\"worker\":\"{}\",\"gpu\":\"{}\",\"temp_c\":{},\"tx_claim\":\"{tx_claim}\"}}",
                    state.worker_addr,
                    json_escape(&hw.gpu_name),
                    hw.gpu_temp_celsius
                ),
            );
        }
        ("POST", "/infer") => {
            let task_id = extract_json_u64(&body, "task_id").unwrap_or(0);
            let system = extract_json_string(&body, "system")
                .unwrap_or_else(|| "Sei l'assistente AI locale di Magma su Tether QVAC.".into());
            let prompt = extract_json_string(&body, "prompt").unwrap_or_default();

            match state.qvac.chat(&system, &prompt) {
                Ok(reply) => {
                    let temp = read_nvidia_snapshot(50.0)
                        .map(|s| s.gpu_temp_celsius)
                        .unwrap_or(0);
                    {
                        let mut map = state.transcripts.lock().unwrap();
                        let entry = map.entry(task_id).or_default();
                        entry.push_str(&format!("U:{prompt}\nA:{}\n", reply.content));
                    }
                    println!(
                        "[WORKER] Inferenza QVAC Cottimo #{task_id}: {} tok in {} ms (GPU {}°C)",
                        reply.total_tokens, reply.elapsed_ms, temp
                    );
                    write_http_json(
                        &mut stream,
                        "200 OK",
                        &format!(
                            "{{\"ok\":true,\"model\":\"{}\",\"prompt_tokens\":{},\"completion_tokens\":{},\"total_tokens\":{},\"elapsed_ms\":{},\"gpu_temp_c\":{temp},\"content\":\"{}\"}}",
                            json_escape(&reply.model),
                            reply.prompt_tokens,
                            reply.completion_tokens,
                            reply.total_tokens,
                            reply.elapsed_ms,
                            json_escape(&reply.content)
                        ),
                    );
                }
                Err(e) => {
                    write_http_json(
                        &mut stream,
                        "502 Bad Gateway",
                        &format!(
                            "{{\"ok\":false,\"error\":\"{}\"}}",
                            json_escape(&e.to_string())
                        ),
                    );
                }
            }
        }
        ("POST", "/finish") => {
            let task_id = extract_json_u64(&body, "task_id").unwrap_or(0);
            let transcript = state
                .transcripts
                .lock()
                .unwrap()
                .remove(&task_id)
                .unwrap_or_default();

            let (result_hash, tx_submit) = if let Some(ledger) = &state.ledger {
                let hash = match ledger.keccak(&transcript) {
                    Ok(h) => h,
                    Err(e) => {
                        write_http_json(
                            &mut stream,
                            "500 Internal Server Error",
                            &format!(
                                "{{\"submitted\":false,\"error\":\"{}\"}}",
                                json_escape(&e.to_string())
                            ),
                        );
                        return;
                    }
                };
                match ledger.submit_result(&state.worker_pk, task_id, &hash) {
                    Ok(tx) => {
                        println!(
                            "[WORKER] On-Chain submitResult(#{task_id}, {hash}) firmato | tx: {tx}"
                        );
                        (hash, tx)
                    }
                    Err(e) => {
                        write_http_json(
                            &mut stream,
                            "500 Internal Server Error",
                            &format!(
                                "{{\"submitted\":false,\"error\":\"{}\"}}",
                                json_escape(&e.to_string())
                            ),
                        );
                        return;
                    }
                }
            } else {
                (
                    "0x0000000000000000000000000000000000000000000000000000000000000001".into(),
                    "offchain".into(),
                )
            };

            write_http_json(
                &mut stream,
                "200 OK",
                &format!(
                    "{{\"submitted\":true,\"task_id\":{task_id},\"result_hash\":\"{result_hash}\",\"tx_submit\":\"{tx_submit}\"}}"
                ),
            );
        }
        _ => write_http_json(
            &mut stream,
            "404 Not Found",
            "{\"error\":\"Endpoint Worker non trovato\"}",
        ),
    }
}

fn run_standalone_demo(args: &[String]) {
    println!("==============================================================");
    println!("  MAGMA WORKER NODE v0.1.0  (magma.crypto | QVAC + WDK)");
    println!("==============================================================\n");

    let hw = match read_nvidia_snapshot(50.0) {
        Ok(snap) => snap,
        Err(err) => {
            eprintln!("[ERRORE] Impossibile leggere la GPU NVIDIA locale: {err}");
            return;
        }
    };

    println!("[PRE-FLIGHT HARDWARE LIVE]");
    println!("  GPU             : {}", hw.gpu_name);
    println!(
        "  VRAM            : {} MiB liberi / {} MiB totali",
        hw.vram_free_mib, hw.vram_total_mib
    );
    println!("  Temperatura     : {} °C", hw.gpu_temp_celsius);
    println!("  Utilizzo GPU    : {}%", hw.gpu_utilization_pct);
    println!(
        "  Alimentazione   : {}",
        if hw.on_ac_power {
            "AC (rete elettrica)"
        } else {
            "Batteria"
        }
    );
    println!(
        "  Throughput QVAC : {:.1} tok/s (calibrato)\n",
        hw.local_throughput_units_per_sec
    );

    let policy = HitlPolicy::default();
    let catalog = builtin_qvac_catalog();
    let passport =
        CapabilityProfile::discover_from_hardware(&hw, policy.max_start_temp_celsius, &catalog);

    println!("[AUTO-DISCOVERY PASSAPORTO HARDWARE -> FEEDBACK ALLA RETE]");
    println!(
        "  Classe massima  : {}",
        passport
            .max_supported_class
            .map(|c| c.label())
            .unwrap_or("Nessuna (GPU non pronta)")
    );
    println!(
        "  Margine termico : +{} °C",
        passport.thermal_headroom_celsius
    );
    println!("  Modelli idonei  : {}", passport.eligible_models.join(", "));
    println!(
        "  Modelli esclusi : {}",
        passport.excluded_models.join(" | ")
    );
    let heartbeat_json = passport.to_network_feedback_json("0xMyRTX3070WorkerWDK");
    println!("  Heartbeat JSON  : {heartbeat_json}\n");

    if let Some(trust_url) = arg_value(args, "--connect") {
        let endpoint = format!("{}/heartbeat", trust_url.trim_end_matches('/'));
        println!("[NETWORK FEEDBACK] Invio Passaporto Hardware a {endpoint}...");
        match http_post_json(&endpoint, &heartbeat_json) {
            Ok(resp) => println!("  => Risposta Trust Node: {}\n", resp.body),
            Err(err) => eprintln!("  => Errore invio heartbeat: {err}\n"),
        }
    }

    println!("[POLICY HITL ATTIVA]");
    println!(
        "  Auto-accept     : se durata stimata <= {} min",
        policy.auto_accept_max_minutes
    );
    println!(
        "  Soglia termica  : <= {} °C",
        policy.max_start_temp_celsius
    );
    println!(
        "  Min compenso/h  : {}/h\n",
        format_usdt(policy.min_reward_micro_usdt_per_hour)
    );

    let offers = vec![
        TaskOffer {
            task_id: 101,
            network_name: "Magma Verified Alpha".into(),
            tier: TrustTier::Verified,
            model_name: "Llama-3.2-3B-Q4_0 (QVAC)".into(),
            required_vram_mib: 3_200,
            work_units: 50_000,
            lease_duration_secs: 3_600,
            net_worker_reward_micro_usdt: 8_000_000,
            is_bounty: false,
        },
        TaskOffer {
            task_id: 102,
            network_name: "Magma Privacy Pool (Tether Genesis Bounty)".into(),
            tier: TrustTier::Privacy,
            model_name: "Qwen-7B-LoRA-Q4 (QVAC)".into(),
            required_vram_mib: 5_200,
            work_units: 112_500,
            lease_duration_secs: 5_400,
            net_worker_reward_micro_usdt: 15_000_000,
            is_bounty: true,
        },
    ];

    for offer in offers {
        println!("--------------------------------------------------------------");
        println!(
            "Offerta Cottimo #{} | {} ({:?}) {}",
            offer.task_id,
            offer.network_name,
            offer.tier,
            if offer.is_bounty {
                "[USEFUL-WORK BOUNTY]"
            } else {
                "[CLIENTE]"
            }
        );
        println!(
            "  Modello: {} | VRAM: {} MiB | Compenso netto Worker: {}",
            offer.model_name,
            offer.required_vram_mib,
            format_usdt(offer.net_worker_reward_micro_usdt)
        );

        match evaluate_offer(&hw, &offer, &policy) {
            PreflightDecision::AutoAccept {
                estimated_minutes,
                estimated_usdt_per_hour,
            } => {
                println!(
                    "  => DECISIONE: [AUTO-ACCEPT] ~{} min stimati ({:.2} USDt/h).",
                    estimated_minutes, estimated_usdt_per_hour
                );
                run_kaizen_lifecycle_demo(offer.task_id, offer.tier, 10_000_000);
            }
            PreflightDecision::AskHuman {
                estimated_minutes,
                estimated_usdt_per_hour,
                reason,
            } => {
                println!("  => DECISIONE: [CHIEDI ALL'UTENTE - HITL]");
                println!("     Motivo: {reason}");
                println!(
                    "     Prompt: \"Vuoi impegnare la {} per ~{} min ({:.2} USDt/h, netto {})? [Sì / No]\"",
                    hw.gpu_name,
                    estimated_minutes,
                    estimated_usdt_per_hour,
                    format_usdt(offer.net_worker_reward_micro_usdt)
                );
            }
            PreflightDecision::Reject { reason } => {
                println!("  => DECISIONE: [RIFIUTO SILENZIOSO] {reason}");
            }
        }
        println!();
    }
}

fn run_kaizen_lifecycle_demo(task_id: u64, tier: TrustTier, gross_reward_micro_usdt: u64) {
    let mut task = Task::new(
        task_id,
        1,
        "0xClientWalletWDK",
        "sha256:qvac-batch-inference-spec",
        gross_reward_micro_usdt,
        3_600,
        false,
    );

    let now = 1_700_000_000;
    let deadline = task.claim("0xMyRTX3070WorkerWDK", true, now).unwrap();
    task.submit(
        "0xMyRTX3070WorkerWDK",
        "sha256:verified-qvac-output",
        now + 1_200,
    )
    .unwrap();
    let worker = task.settle().unwrap();

    let split = FeeSplitBps::preset(tier);
    let breakdown = PayoutBreakdown::compute(
        gross_reward_micro_usdt,
        split,
        20_000 * MICRO_USDT_PER_UNIT,
        80_000 * MICRO_USDT_PER_UNIT,
    );

    println!("  [COTTIMO KAIZEN COMPLETATO & LIQUIDATO]");
    println!("     Worker pagato ({worker}) entro deadline {deadline}:");
    println!(
        "     - Totale Escrow Cliente : {}",
        format_usdt(breakdown.total)
    );
    println!(
        "     - Compute Worker  (80%) : {}",
        format_usdt(breakdown.worker)
    );
    println!(
        "     - Operatore TN     (9%) : {}",
        format_usdt(breakdown.operator_commission)
    );
    println!(
        "     - Staker Yield     (8%) : {} (Self-Bond: {}, Delegatori: {})",
        format_usdt(breakdown.operator_self_bond_yield + breakdown.delegated_stakers_yield),
        format_usdt(breakdown.operator_self_bond_yield),
        format_usdt(breakdown.delegated_stakers_yield)
    );
    println!(
        "     - Protocol/Gas     (3%) : {}",
        format_usdt(breakdown.protocol_and_gas)
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_and_signs_p2p_heartbeat_with_holepunch_relay_transport() {
        let cast_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join(".tools")
            .join("foundry")
            .join("cast.exe");
        let cast_bin = if cast_path.exists() {
            cast_path
        } else {
            PathBuf::from("cast")
        };
        let signer = CastLedger::new(cast_bin, "http://127.0.0.1:8545", "0x0", "0x0");

        let hw = HardwareSnapshot {
            gpu_name: "NVIDIA GeForce RTX 3070 Laptop GPU".into(),
            vram_total_mib: 8192,
            vram_free_mib: 7486,
            gpu_temp_celsius: 60,
            gpu_utilization_pct: 5,
            on_ac_power: true,
            local_throughput_units_per_sec: 50.0,
        };
        let catalog = builtin_qvac_catalog();
        let passport = CapabilityProfile::discover_from_hardware(&hw, 74, &catalog);
        let transport = TransportKind::HolepunchRelay {
            relay_url: "wss://relay.magma.crypto/holepunch".into(),
            peer_id: "magma-peer-e93b906".into(),
        };

        let json = build_signed_heartbeat_json(
            &hw,
            &passport,
            LocalDevAccounts::WORKER_ADDR,
            LocalDevAccounts::WORKER_PK,
            "http://127.0.0.1:7800",
            &transport,
            "hwfp-worker-test-01",
            42,
            &signer,
        )
        .unwrap();

        assert_eq!(extract_json_u64(&json, "nonce"), Some(42));
        assert_eq!(
            extract_json_string(&json, "transport_mode").as_deref(),
            Some("holepunch-relay")
        );
        assert_eq!(
            extract_json_string(&json, "hardware_fingerprint").as_deref(),
            Some("hwfp-worker-test-01")
        );
        let sig = extract_json_string(&json, "signature").unwrap();
        let ts = extract_json_u64(&json, "timestamp_secs").unwrap();

        let reconstructed = SignedHeartbeat {
            worker: LocalDevAccounts::WORKER_ADDR.to_string(),
            endpoint: "http://127.0.0.1:7800".to_string(),
            gpu: hw.gpu_name,
            vram_total_mib: hw.vram_total_mib as u32,
            vram_free_mib: hw.vram_free_mib as u32,
            temp_c: hw.gpu_temp_celsius as u8,
            ac_power: hw.on_ac_power,
            tok_per_sec: hw.local_throughput_units_per_sec as f32,
            eligible_models: passport.eligible_models,
            hardware_fingerprint: "hwfp-worker-test-01".to_string(),
            timestamp_secs: ts,
            nonce: 42,
            transport,
            signature: sig.clone(),
        };

        assert!(signer
            .verify_heartbeat_signature(
                LocalDevAccounts::WORKER_ADDR,
                &reconstructed.canonical_message(),
                &sig,
            )
            .unwrap());
    }

    #[test]
    fn check_update_report_respects_feature_flag_and_channel() {
        let (dec_disabled, json_disabled) =
            build_check_update_report("v0.4.0-pilot", "pilot", false, None);
        assert_eq!(dec_disabled, UpdateDecision::Disabled);
        assert_eq!(
            extract_json_string(&json_disabled, "current_version").as_deref(),
            Some("v0.4.0-pilot")
        );
        assert_eq!(
            extract_json_string(&json_disabled, "channel").as_deref(),
            Some("pilot")
        );
        assert!(json_disabled.contains(r#""updater_enabled":false"#));

        let (dec_enabled, json_enabled) =
            build_check_update_report("v0.4.0-pilot", "pilot", true, None);
        assert_eq!(dec_enabled, UpdateDecision::UpToDate);
        assert!(json_enabled.contains(r#""updater_enabled":true"#));
    }
}
