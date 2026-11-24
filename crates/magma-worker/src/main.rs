//! `magma-worker`: Nodo Worker GPU di Magma (`magma.crypto`).
//!
//! Modalità supportate:
//! - Default (senza `--daemon`): legge telemetria live GPU, stampa Passaporto Hardware + demo HITL/10 USDt.
//! - `--daemon --bind 127.0.0.1:7800 --connect http://127.0.0.1:7700`:
//!   1. Auto-scopre la GPU NVIDIA locale e invia il Passaporto Hardware al Trust Network Node.
//!   2. Si mette in ascolto HTTP (`POST /claim`, `POST /infer`, `POST /finish`) usando SOLO la propria
//!      chiave Worker (`WORKER_PK`) su Anvil e il proprio motore locale Tether QVAC (`:11435`).

use std::collections::HashMap;
use std::env;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use magma_core::models::{builtin_qvac_catalog, CapabilityProfile};
use magma_core::net_http::{
    extract_json_string, extract_json_u64, http_post_json, json_escape, read_http_request,
    write_http_json,
};
use magma_core::policy::{evaluate_offer, HitlPolicy, PreflightDecision, TaskOffer};
use magma_core::task::Task;
use magma_core::tokenomics::{
    format_usdt, FeeSplitBps, PayoutBreakdown, TrustTier, MICRO_USDT_PER_UNIT,
};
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
    if args.iter().any(|a| a == "--daemon") {
        run_daemon_mode(&args);
        return;
    }
    run_standalone_demo(&args);
}

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn build_optional_ledger() -> Option<CastLedger> {
    let usdt = env::var("MAGMA_USDT_ADDR").ok().filter(|s| !s.is_empty())?;
    let escrow = env::var("MAGMA_ESCROW_ADDR").ok().filter(|s| !s.is_empty())?;
    let rpc = env::var("MAGMA_RPC_URL").unwrap_or_else(|_| "http://127.0.0.1:8545".into());
    let cast = env::var("MAGMA_CAST_BIN")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r".tools\foundry\cast.exe"));
    Some(CastLedger::new(cast, rpc, usdt, escrow))
}

fn run_daemon_mode(args: &[String]) {
    let bind_addr = arg_value(args, "--bind").unwrap_or_else(| | "127.0.0.1:7800".into());
    let endpoint = format!("http://{bind_addr}");
    let trust_url = arg_value(args, "--connect")
        .or_else(|| env::var("MAGMA_TRUST_URL").ok())
        .unwrap_or_else(|| "http://127.0.0.1:7700".into());
    let qvac_url = env::var("MAGMA_QVAC_URL").unwrap_or_else(|_| "http://127.0.0.1:11435".into());

    let hw = read_nvidia_snapshot(50.0).expect("Lettura nvidia-smi fallita");
    let policy = HitlPolicy::default();
    let catalog = builtin_qvac_catalog();
    let passport =
        CapabilityProfile::discover_from_hardware(&hw, policy.max_start_temp_celsius, &catalog);

    let worker_addr = LocalDevAccounts::WORKER_ADDR.to_string();
    let heartbeat_json = passport.to_network_feedback_json_with_endpoint(&worker_addr, &endpoint);

    println!("==================================================================");
    println!("  MAGMA WORKER DAEMON  |  {endpoint}");
    println!("  GPU: {} ({} MiB liberi, {}°C)", hw.gpu_name, hw.vram_free_mib, hw.gpu_temp_celsius);
    println!("  Wallet Worker: {worker_addr}");
    println!("  QVAC locale  : {qvac_url}");
    println!("==================================================================");

    // Invia il Passaporto Hardware iniziale al Trust Network Node + thread heartbeat ogni 5 secondi
    let hb_url = format!("{}/heartbeat", trust_url.trim_end_matches('/'));
    match http_post_json(&hb_url, &heartbeat_json) {
        Ok(resp) => println!("[WORKER] Heartbeat registrato sul Trust Node ({hb_url}): {}", resp.body),
        Err(err) => eprintln!("[WORKER] Avviso: Trust Node non ancora raggiungibile ({err})"),
    }

    let bg_hb_url = hb_url.clone();
    let bg_worker_addr = worker_addr.clone();
    let bg_endpoint = endpoint.clone();
    let bg_max_temp = policy.max_start_temp_celsius;
    thread::spawn(move || {
        let cat = builtin_qvac_catalog();
        loop {
            thread::sleep(Duration::from_secs(5));
            if let Ok(live_hw) = read_nvidia_snapshot(50.0) {
                let live_pass = CapabilityProfile::discover_from_hardware(&live_hw, bg_max_temp, &cat);
                let json = live_pass.to_network_feedback_json_with_endpoint(&bg_worker_addr, &bg_endpoint);
                let _ = http_post_json(&bg_hb_url, &json);
            }
        }
    });

    let state = Arc::new(WorkerDaemonState {
        worker_addr,
        worker_pk: LocalDevAccounts::WORKER_PK.to_string(),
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
            let temp = read_nvidia_snapshot(50.0).map(|s| s.gpu_temp_celsius).unwrap_or(0);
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
            let model_name = extract_json_string(&body, "model").unwrap_or_else(|| "QWEN3_600M_INST_Q4".into());

            // Pre-Flight live reale prima di accettare il cottimo!
            let hw = match read_nvidia_snapshot(50.0) {
                Ok(s) => s,
                Err(e) => {
                    write_http_json(&mut stream, "500 Internal Server Error", &format!("{{\"claimed\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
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
                PreflightDecision::AutoAccept { estimated_minutes, .. } => {
                    println!(
                        "[WORKER] Pre-Flight OK (GPU {}°C, VRAM {} MiB) -> HITL AUTO-ACCEPT Cottimo #{task_id} (~{estimated_minutes} min, {model_name})",
                        hw.gpu_temp_celsius, hw.vram_free_mib
                    );
                }
                PreflightDecision::AskHuman { reason, .. } => {
                    println!("[WORKER] HITL policy AskHuman ({reason}) -> confermato per demo.");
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
                        write_http_json(&mut stream, "500 Internal Server Error", &format!("{{\"claimed\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
                        return;
                    }
                }
            } else {
                "offchain-simulated".into()
            };

            state.transcripts.lock().unwrap().insert(task_id, String::new());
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
                    let temp = read_nvidia_snapshot(50.0).map(|s| s.gpu_temp_celsius).unwrap_or(0);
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
                        &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())),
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
                        write_http_json(&mut stream, "500 Internal Server Error", &format!("{{\"submitted\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
                        return;
                    }
                };
                match ledger.submit_result(&state.worker_pk, task_id, &hash) {
                    Ok(tx) => {
                        println!("[WORKER] On-Chain submitResult(#{task_id}, {hash}) firmato | tx: {tx}");
                        (hash, tx)
                    }
                    Err(e) => {
                        write_http_json(&mut stream, "500 Internal Server Error", &format!("{{\"submitted\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
                        return;
                    }
                }
            } else {
                ("0x0000000000000000000000000000000000000000000000000000000000000001".into(), "offchain".into())
            };

            write_http_json(
                &mut stream,
                "200 OK",
                &format!(
                    "{{\"submitted\":true,\"task_id\":{task_id},\"result_hash\":\"{result_hash}\",\"tx_submit\":\"{tx_submit}\"}}"
                ),
            );
        }
        _ => write_http_json(&mut stream, "404 Not Found", "{\"error\":\"Endpoint Worker non trovato\"}"),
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
        if hw.on_ac_power { "AC (rete elettrica)" } else { "Batteria" }
    );
    println!("  Throughput QVAC : {:.1} tok/s (calibrato)\n", hw.local_throughput_units_per_sec);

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
    println!("  Margine termico : +{} °C", passport.thermal_headroom_celsius);
    println!("  Modelli idonei  : {}", passport.eligible_models.join(", "));
    println!("  Modelli esclusi : {}", passport.excluded_models.join(" | "));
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
    println!("  Auto-accept     : se durata stimata <= {} min", policy.auto_accept_max_minutes);
    println!("  Soglia termica  : <= {} °C", policy.max_start_temp_celsius);
    println!("  Min compenso/h  : {}/h\n", format_usdt(policy.min_reward_micro_usdt_per_hour));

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
            if offer.is_bounty { "[USEFUL-WORK BOUNTY]" } else { "[CLIENTE]" }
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
    task.submit("0xMyRTX3070WorkerWDK", "sha256:verified-qvac-output", now + 1_200).unwrap();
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
    println!("     - Totale Escrow Cliente : {}", format_usdt(breakdown.total));
    println!("     - Compute Worker  (80%) : {}", format_usdt(breakdown.worker));
    println!("     - Operatore TN     (9%) : {}", format_usdt(breakdown.operator_commission));
    println!(
        "     - Staker Yield     (8%) : {} (Self-Bond: {}, Delegatori: {})",
        format_usdt(breakdown.operator_self_bond_yield + breakdown.delegated_stakers_yield),
        format_usdt(breakdown.operator_self_bond_yield),
        format_usdt(breakdown.delegated_stakers_yield)
    );
    println!("     - Protocol/Gas     (3%) : {}", format_usdt(breakdown.protocol_and_gas));
}
