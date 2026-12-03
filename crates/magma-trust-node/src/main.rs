//! `magma-trust-node`: Server H24 del Trusted Advisor (Trust Network Operator).
//!
//! Responsabilità separate (zero condivisione chiavi):
//! - Detiene SOLO la chiave dell'Operatore (`OPERATOR_PK`) per `dispatchSubscriptionTask` e `verifyAndSettle`.
//! - Riceve gli heartbeat (`POST /heartbeat`) con il Passaporto Hardware + endpoint dei Worker
//!   (con verifica firma EIP-191 + anti-replay + anti-Sybil quando `MAGMA_FF_MULTI_WORKER_P2P=true`).
//! - Esegue Model-Aware Routing multi-worker con failover automatico e protezione Anti-Downgrade
//!   (`POST /route`, `POST /session/open`), oltre a `GET /p2p/peers` e `POST /p2p/spot-check`.
//! - Inoltra le richieste di inferenza al Worker selezionato (`POST /session/chat`) e
//!   chiude/liquida il cottimo su blockchain alla fine (`POST /session/close`).

use std::collections::HashMap;
use std::env;
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

const CONSOLE_HTML: &str = include_str!("../../../web/index.html");

use magma_core::freemium::{
    derive_ip_subnet, select_free_tier_worker, sha256, sign_free_ref_token, verify_free_ref_token,
    FairUseRateLimiter, FreeGateError, FreeRefPayload, FreeRefTouch, FreeTierAttributionLedger,
    FREE_REF_TTL_SECS,
};
use magma_core::models::{builtin_qvac_catalog, ModelClass};
use magma_core::net_http::{
    extract_json_bool, extract_json_f64, extract_json_string, extract_json_string_array,
    extract_json_u64, http_post_json, json_escape, read_http_request_with_meta, write_http_json,
    write_http_json_with_headers, HttpRequestMeta,
};
use magma_core::p2p::{
    PeerRecord, PeerRegistry, SignedHeartbeat, TransportKind, WorkerQuarantineState,
    DEFAULT_PEER_TTL_SECS,
};
use magma_ledger::{CastLedger, LocalDevAccounts};

const MAX_ROUTING_TEMP_C: u8 = 78;

#[derive(Debug, Clone)]
pub struct WorkerRecord {
    pub worker_address: String,
    pub endpoint: String,
    pub gpu_name: String,
    pub vram_free_mib: u64,
    pub temp_c: u32,
    pub ac_power: bool,
    pub max_class: String,
    pub tok_per_sec: f64,
    pub eligible_models: Vec<String>,
    pub last_seen_secs: u64,
}

#[derive(Debug, Clone)]
pub struct ActiveSession {
    pub task_id: u64,
    pub model: String,
    pub worker_address: String,
    pub worker_endpoint: String,
}

#[derive(Debug, Default)]
pub struct NetworkRegistry {
    pub network_name: String,
    pub tier: String,
    pub stake_usdt: u64,
    pub workers: HashMap<String, WorkerRecord>,
    pub p2p: PeerRegistry,
    pub sessions: HashMap<u64, ActiveSession>,
    pub local_task_counter: u64,
}

impl NetworkRegistry {
    pub fn new(name: impl Into<String>, tier: impl Into<String>, stake_usdt: u64) -> Self {
        Self {
            network_name: name.into(),
            tier: tier.into(),
            stake_usdt,
            workers: HashMap::new(),
            p2p: PeerRegistry::new(),
            sessions: HashMap::new(),
            local_task_counter: 100,
        }
    }

    pub fn upsert_worker(&mut self, record: WorkerRecord) {
        let next_nonce = self.p2p.last_nonce(&record.worker_address).saturating_add(1);
        let vram_mib = record.vram_free_mib.min(u32::MAX as u64) as u32;
        let hb = SignedHeartbeat {
            worker: record.worker_address.clone(),
            endpoint: record.endpoint.clone(),
            gpu: record.gpu_name.clone(),
            vram_total_mib: vram_mib,
            vram_free_mib: vram_mib,
            temp_c: record.temp_c.min(u8::MAX as u32) as u8,
            ac_power: record.ac_power,
            tok_per_sec: record.tok_per_sec as f32,
            eligible_models: record.eligible_models.clone(),
            hardware_fingerprint: String::new(),
            timestamp_secs: record.last_seen_secs,
            nonce: next_nonce,
            transport: TransportKind::DirectHttp,
            signature: String::new(),
        };
        let _ = self
            .p2p
            .register_heartbeat(hb, false, false, record.last_seen_secs);
        self.workers.insert(record.worker_address.clone(), record);
    }

    pub fn register_p2p_heartbeat(
        &mut self,
        hb: SignedHeartbeat,
        max_class: String,
        sig_verified: bool,
        require_sig: bool,
        now_secs: u64,
    ) -> Result<WorkerQuarantineState, String> {
        let state = self
            .p2p
            .register_heartbeat(hb.clone(), sig_verified, require_sig, now_secs)?;

        let legacy_rec = WorkerRecord {
            worker_address: hb.worker.clone(),
            endpoint: hb.endpoint,
            gpu_name: hb.gpu,
            vram_free_mib: hb.vram_free_mib as u64,
            temp_c: hb.temp_c as u32,
            ac_power: hb.ac_power,
            max_class,
            tok_per_sec: hb.tok_per_sec as f64,
            eligible_models: hb.eligible_models,
            last_seen_secs: now_secs,
        };
        self.workers.insert(hb.worker, legacy_rec);
        Ok(state)
    }

    pub fn route_for_model(&self, model_id: &str, now_secs: u64) -> Option<&WorkerRecord> {
        let candidates = self.p2p.route_model_with_failover(
            model_id,
            MAX_ROUTING_TEMP_C,
            now_secs,
            DEFAULT_PEER_TTL_SECS,
        );
        let best = candidates.first()?;
        self.workers
            .get(&best.worker)
            .or_else(|| {
                self.workers
                    .values()
                    .find(|w| w.worker_address.eq_ignore_ascii_case(&best.worker))
            })
    }

    pub fn route_for_model_with_failover(
        &mut self,
        model_id: &str,
        now_secs: u64,
    ) -> Vec<PeerRecord> {
        self.p2p.select_fair_worker_with_failover(
            model_id,
            MAX_ROUTING_TEMP_C,
            now_secs,
            DEFAULT_PEER_TTL_SECS,
        )
    }
}

struct TrustNodeApp {
    registry: Mutex<NetworkRegistry>,
    ledger: Option<CastLedger>,
    cast_verifier: CastLedger,
    operator_pk: String,
    p2p_enabled: bool,
    free_limiter: Mutex<FairUseRateLimiter>,
    free_ledger: Mutex<FreeTierAttributionLedger>,
    free_secret: Vec<u8>,
    free_nonce: AtomicU64,
    allow_localhost_self_route: bool,
}

fn build_free_secret() -> Vec<u8> {
    if let Ok(sec) = env::var("MAGMA_FREE_HMAC_SECRET") {
        if !sec.trim().is_empty() {
            return sec.into_bytes();
        }
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seed = format!("magma-free-ephemeral|{}|{nanos}", std::process::id());
    sha256(seed.as_bytes()).to_vec()
}

fn env_flag_enabled(key: &str) -> bool {
    env::var(key)
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
        .unwrap_or(false)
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

fn build_cast_verifier() -> CastLedger {
    CastLedger::new(resolve_cast_bin(), "http://127.0.0.1:8545", "0x0", "0x0")
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn main() {
    let bind_addr = env::var("MAGMA_TRUST_BIND").unwrap_or_else(|_| "127.0.0.1:7700".into());
    let ledger = build_optional_ledger();
    let p2p_enabled = env_flag_enabled("MAGMA_FF_MULTI_WORKER_P2P");
    let onchain_label = if ledger.is_some() {
        "ANVIL ON-CHAIN ATTIVO"
    } else {
        "OFF-CHAIN"
    };
    let p2p_label = if p2p_enabled {
        "ATTIVO (EIP-191 + Anti-Replay + Anti-Sybil + Failover)"
    } else {
        "LEGACY COMPAT (MAGMA_FF_MULTI_WORKER_P2P=false)"
    };

    let app = Arc::new(TrustNodeApp {
        registry: Mutex::new(NetworkRegistry::new(
            "Magma Verified Alpha",
            "Verified",
            100_000,
        )),
        ledger,
        cast_verifier: build_cast_verifier(),
        operator_pk: LocalDevAccounts::OPERATOR_PK.to_string(),
        p2p_enabled,
        free_limiter: Mutex::new(FairUseRateLimiter::new()),
        free_ledger: Mutex::new(FreeTierAttributionLedger::new()),
        free_secret: build_free_secret(),
        free_nonce: AtomicU64::new(1),
        allow_localhost_self_route: env_flag_enabled("MAGMA_FREE_ALLOW_LOCALHOST"),
    });

    let listener =
        TcpListener::bind(&bind_addr).expect("Impossibile avviare Trust Node TcpListener");
    println!("==================================================================");
    println!("  MAGMA TRUST NETWORK NODE H24  |  http://{bind_addr}");
    println!("  Network: Magma Verified Alpha (Tier: Verified | Stake: 100k USDt)");
    println!("  Settlement: {onchain_label}");
    println!("  Multi-Worker P2P: {p2p_label}");
    println!("==================================================================");
    println!("  Endpoints: /health, /workers, /heartbeat, /p2p/heartbeat, /route,");
    println!("             /p2p/peers, /p2p/spot-check, /free/status, /free/route,");
    println!("             /session/open, /session/chat, /session/close\n");

    for stream in listener.incoming() {
        if let Ok(stream) = stream {
            let app_ref = Arc::clone(&app);
            thread::spawn(move || handle_connection(stream, app_ref));
        }
    }
}

fn handle_connection(mut stream: TcpStream, app: Arc<TrustNodeApp>) {
    let meta = match read_http_request_with_meta(&mut stream) {
        Ok(v) => v,
        Err(_) => return,
    };
    let method = meta.method.as_str();
    let path = meta.path.as_str();
    let body = meta.body.as_str();

    match (method, path) {
        ("GET", "/") | ("GET", "/index.html") => {
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{CONSOLE_HTML}",
                CONSOLE_HTML.len()
            );
            let _ = stream.write_all(resp.as_bytes());
        }
        ("GET", "/balances") => handle_balances(&mut stream, &app),
        ("POST", "/subscribe") => handle_subscribe(&mut stream, &app),
        ("POST", "/claim-all") => handle_claim_all(&mut stream, &app),
        ("GET", "/health") => {
            let guard = app.registry.lock().unwrap();
            write_http_json(
                &mut stream,
                "200 OK",
                &format!(
                    "{{\"status\":\"ok\",\"network\":\"{}\",\"tier\":\"{}\",\"stake_usdt\":{},\"workers_online\":{},\"p2p_enabled\":{}}}",
                    guard.network_name,
                    guard.tier,
                    guard.stake_usdt,
                    guard.workers.len(),
                    app.p2p_enabled
                ),
            );
        }
        ("GET", "/workers") => {
            let guard = app.registry.lock().unwrap();
            let items: Vec<String> = guard
                .workers
                .values()
                .map(|w| {
                    let models = w
                        .eligible_models
                        .iter()
                        .map(|m| format!("\"{m}\""))
                        .collect::<Vec<_>>()
                        .join(",");
                    format!(
                        "{{\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"vram_free_mib\":{},\"temp_c\":{},\"max_class\":\"{}\",\"tok_per_sec\":{:.1},\"eligible_models\":[{models}]}}",
                        w.worker_address,
                        w.endpoint,
                        w.gpu_name,
                        w.vram_free_mib,
                        w.temp_c,
                        w.max_class,
                        w.tok_per_sec
                    )
                })
                .collect();
            write_http_json(&mut stream, "200 OK", &format!("[{}]", items.join(",")));
        }
        ("GET", "/p2p/peers") => handle_p2p_peers(&mut stream, &app),
        ("POST", "/p2p/spot-check") => handle_p2p_spot_check(&mut stream, body, &app),
        ("POST", "/heartbeat") | ("POST", "/p2p/heartbeat") => {
            handle_heartbeat(&mut stream, body, &meta.remote_ip, &app)
        }
        ("GET", "/free/status") => handle_free_status(&mut stream, &meta, &app),
        ("POST", "/free/route") => handle_free_route(&mut stream, &meta, &app),
        ("POST", "/route") => {
            let model_id = extract_json_string(body, "model").unwrap_or_default();
            let candidates = {
                let mut guard = app.registry.lock().unwrap();
                guard.route_for_model_with_failover(&model_id, now_unix_secs())
            };
            match candidates.first() {
                Some(w) => {
                    let failover_list = candidates[1..]
                        .iter()
                        .map(|c| format!("\"{}\"", json_escape(&c.worker)))
                        .collect::<Vec<_>>()
                        .join(",");
                    write_http_json(
                        &mut stream,
                        "200 OK",
                        &format!(
                            "{{\"routed\":true,\"model\":\"{}\",\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"temp_c\":{},\"tok_per_sec\":{:.1},\"transport\":\"{}\",\"failover_count\":{},\"failover_candidates\":[{failover_list}]}}",
                            json_escape(&model_id),
                            json_escape(&w.worker),
                            json_escape(&w.endpoint),
                            json_escape(&w.gpu),
                            w.temp_c,
                            w.tok_per_sec,
                            w.transport.as_wire_str(),
                            candidates.len().saturating_sub(1)
                        ),
                    );
                }
                None => write_http_json(
                    &mut stream,
                    "503 Service Unavailable",
                    &format!(
                        "{{\"routed\":false,\"model\":\"{}\",\"reason\":\"Nessun worker online soddisfa i requisiti hardware per questo modello (downgrade vietato)\"}}",
                        json_escape(&model_id)
                    ),
                ),
            }
        }
        ("POST", "/session/open") => handle_session_open(&mut stream, body, &app),
        ("POST", "/session/chat") => handle_session_chat(&mut stream, body, &app),
        ("POST", "/session/close") => handle_session_close(&mut stream, body, &app),
        _ => write_http_json(
            &mut stream,
            "404 Not Found",
            "{\"error\":\"Endpoint non trovato\"}",
        ),
    }
}

fn handle_heartbeat(stream: &mut TcpStream, body: &str, remote_ip: &str, app: &TrustNodeApp) {
    let now = now_unix_secs();
    let worker_hint = extract_json_string(body, "worker").unwrap_or_default();
    let fallback_nonce = if app.p2p_enabled {
        0
    } else {
        app.registry
            .lock()
            .unwrap()
            .p2p
            .last_nonce(&worker_hint)
            .saturating_add(1)
    };

    let (hb, max_class) = match parse_p2p_heartbeat_json(body, now, fallback_nonce, app.p2p_enabled)
    {
        Ok(v) => v,
        Err(err) => {
            write_http_json(
                stream,
                "400 Bad Request",
                &format!("{{\"accepted\":false,\"error\":\"{}\"}}", json_escape(&err)),
            );
            return;
        }
    };

    let sig_verified = if app.p2p_enabled {
        if hb.signature.trim().is_empty() {
            write_http_json(
                stream,
                "401 Unauthorized",
                "{\"accepted\":false,\"error\":\"Invalid or missing EIP-191 signature\"}",
            );
            return;
        }
        let canonical = hb.canonical_message();
        match app
            .cast_verifier
            .verify_heartbeat_signature(&hb.worker, &canonical, &hb.signature)
        {
            Ok(true) => true,
            Ok(false) => {
                write_http_json(
                    stream,
                    "401 Unauthorized",
                    "{\"accepted\":false,\"error\":\"Invalid or missing EIP-191 signature\"}",
                );
                return;
            }
            Err(e) => {
                write_http_json(
                    stream,
                    "500 Internal Server Error",
                    &format!(
                        "{{\"accepted\":false,\"error\":\"{}\"}}",
                        json_escape(&e.to_string())
                    ),
                );
                return;
            }
        }
    } else {
        false
    };

    let worker_id = hb.worker.clone();
    let endpoint = hb.endpoint.clone();
    let gpu = hb.gpu.clone();
    let vram_free = hb.vram_free_mib;
    let temp_c = hb.temp_c;
    let count = hb.eligible_models.len();
    let transport_wire = hb.transport.as_wire_str();

    let result = {
        let mut guard = app.registry.lock().unwrap();
        let res = guard.register_p2p_heartbeat(
            hb,
            max_class,
            sig_verified,
            app.p2p_enabled,
            now,
        );
        if res.is_ok() {
            guard.p2p.set_worker_network(&worker_id, remote_ip);
        }
        res
    };

    match result {
        Ok(quarantine) => {
            let quarantined = !quarantine.is_healthy();
            println!(
                "[TRUST-NODE] HEARTBEAT Worker {worker_id} ({endpoint}) | {gpu} | VRAM {vram_free} MiB | {temp_c}°C | {count} modelli | transport={transport_wire} | quarantined={quarantined}"
            );
            write_http_json(
                stream,
                "200 OK",
                &format!(
                    "{{\"accepted\":true,\"worker\":\"{}\",\"eligible_models_count\":{count},\"transport\":\"{transport_wire}\",\"quarantined\":{quarantined},\"quarantine_reason\":\"{}\",\"slash_candidate\":{}}}",
                    json_escape(&worker_id),
                    json_escape(quarantine.reason()),
                    quarantine.slash_candidate()
                ),
            );
        }
        Err(err) => {
            let status = if err.contains("Invalid or missing EIP-191") {
                "401 Unauthorized"
            } else if err.contains("Replay") || err.contains("Stale") {
                "409 Conflict"
            } else {
                "400 Bad Request"
            };
            write_http_json(
                stream,
                status,
                &format!("{{\"accepted\":false,\"error\":\"{}\"}}", json_escape(&err)),
            );
        }
    }
}

fn handle_p2p_peers(stream: &mut TcpStream, app: &TrustNodeApp) {
    let guard = app.registry.lock().unwrap();
    let items: Vec<String> = guard
        .p2p
        .peers()
        .into_iter()
        .map(|p| {
            let models = p
                .eligible_models
                .iter()
                .map(|m| format!("\"{}\"", json_escape(m)))
                .collect::<Vec<_>>()
                .join(",");
            let (relay_url, peer_id) = match &p.transport {
                TransportKind::DirectHttp => ("", ""),
                TransportKind::HolepunchRelay { relay_url, peer_id } => {
                    (relay_url.as_str(), peer_id.as_str())
                }
            };
            let q_state = if p.quarantine.is_healthy() {
                "Healthy"
            } else {
                "Quarantined"
            };
            format!(
                "{{\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"vram_total_mib\":{},\"vram_free_mib\":{},\"temp_c\":{},\"ac_power\":{},\"tok_per_sec\":{:.1},\"eligible_models\":[{models}],\"hardware_fingerprint\":\"{}\",\"transport\":\"{}\",\"relay_url\":\"{}\",\"peer_id\":\"{}\",\"last_seen_secs\":{},\"last_nonce\":{},\"sig_verified\":{},\"quarantine\":\"{q_state}\",\"quarantine_reason\":\"{}\",\"slash_candidate\":{},\"spot_checks_passed\":{},\"spot_checks_failed\":{},\"routing_score\":{:.2},\"active_model\":\"{}\",\"active_jobs\":{},\"max_concurrent_jobs\":{},\"worker_staked_usdt\":{:.2},\"peer_subnet\":\"{}\"}}",
                json_escape(&p.worker),
                json_escape(&p.endpoint),
                json_escape(&p.gpu),
                p.vram_total_mib,
                p.vram_free_mib,
                p.temp_c,
                p.ac_power,
                p.tok_per_sec,
                json_escape(&p.hardware_fingerprint),
                p.transport.as_wire_str(),
                json_escape(relay_url),
                json_escape(peer_id),
                p.last_seen_secs,
                p.last_nonce,
                p.sig_verified,
                json_escape(p.quarantine.reason()),
                p.quarantine.slash_candidate(),
                p.spot_checks_passed,
                p.spot_checks_failed,
                p.routing_score(),
                json_escape(&p.active_model),
                p.active_jobs,
                p.max_concurrent_jobs,
                p.worker_staked_usdt,
                json_escape(&p.peer_subnet)
            )
        })
        .collect();
    write_http_json(stream, "200 OK", &format!("[{}]", items.join(",")));
}

fn handle_p2p_spot_check(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let Some(worker) = extract_json_string(body, "worker").filter(|s| !s.trim().is_empty()) else {
        write_http_json(
            stream,
            "400 Bad Request",
            "{\"ok\":false,\"error\":\"campo 'worker' mancante\"}",
        );
        return;
    };
    let expected_class = extract_json_string(body, "expected_class").unwrap_or_default();
    let observed_class = extract_json_string(body, "observed_class").unwrap_or_default();
    let deterministic_match = extract_json_bool(body, "deterministic_match").unwrap_or(false);

    let res = app.registry.lock().unwrap().p2p.record_spot_check(
        &worker,
        &expected_class,
        &observed_class,
        deterministic_match,
    );

    match res {
        Ok(sc) => {
            println!(
                "[TRUST-NODE] SPOT-CHECK Worker {worker}: passed={} slash_candidate={} ({})",
                sc.passed, sc.slash_candidate, sc.reason
            );
            write_http_json(
                stream,
                "200 OK",
                &format!(
                    "{{\"ok\":true,\"worker\":\"{}\",\"passed\":{},\"reason\":\"{}\",\"slash_candidate\":{}}}",
                    json_escape(&worker),
                    sc.passed,
                    json_escape(&sc.reason),
                    sc.slash_candidate
                ),
            );
        }
        Err(err) => write_http_json(
            stream,
            "404 Not Found",
            &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&err)),
        ),
    }
}

fn resolve_model_class(model_id: &str) -> ModelClass {
    builtin_qvac_catalog()
        .into_iter()
        .find(|m| m.id == model_id)
        .map(|m| m.class)
        .unwrap_or(ModelClass::Workstation)
}

fn extract_cookie_value(headers: &HashMap<String, String>, cookie_name: &str) -> Option<String> {
    let raw = headers.get("cookie")?;
    for part in raw.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            if k.trim() == cookie_name {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

fn handle_free_status(stream: &mut TcpStream, meta: &HttpRequestMeta, app: &TrustNodeApp) {
    let now = now_unix_secs();
    let client_subnet = derive_ip_subnet(&meta.remote_ip);
    let eligible_free_workers = {
        let guard = app.registry.lock().unwrap();
        guard
            .p2p
            .peers()
            .into_iter()
            .filter(|p| p.quarantine.is_healthy())
            .filter(|p| now.saturating_sub(p.last_seen_secs) <= DEFAULT_PEER_TTL_SECS)
            .filter(|p| p.ac_power && p.temp_c <= MAX_ROUTING_TEMP_C && p.has_free_slot())
            .count()
    };
    let (per_device_limit, subnet_burst_limit, max_tokens_cap, max_prompt_chars) = {
        let lim = app.free_limiter.lock().unwrap();
        (
            lim.per_device_limit,
            lim.subnet_burst_limit,
            lim.max_tokens_cap,
            lim.max_prompt_chars,
        )
    };
    let epoch = app
        .free_ledger
        .lock()
        .unwrap()
        .compute_epoch_payout_weights(now / 86_400);

    write_http_json(
        stream,
        "200 OK",
        &format!(
            "{{\"ok\":true,\"tier\":\"free\",\"allowed_classes\":[\"EdgeFast\",\"LaptopGpu\"],\"max_req_per_hour\":{per_device_limit},\"subnet_burst_per_hour\":{subnet_burst_limit},\"max_tokens_cap\":{max_tokens_cap},\"max_prompt_chars\":{max_prompt_chars},\"eligible_free_workers\":{eligible_free_workers},\"client_subnet\":\"{}\",\"epoch_id\":{},\"epoch_proof_root\":\"{}\"}}",
            json_escape(&client_subnet),
            epoch.epoch_id,
            epoch.epoch_proof_root
        ),
    );
}

fn handle_free_route(stream: &mut TcpStream, meta: &HttpRequestMeta, app: &TrustNodeApp) {
    let now = now_unix_secs();
    let body = meta.body.as_str();
    let model = extract_json_string(body, "model").unwrap_or_else(|| "QWEN3_600M_INST_Q4".into());
    let preferred_worker = extract_json_string(body, "preferred_worker")
        .filter(|s| !s.trim().is_empty());

    if preferred_worker.is_some() {
        write_http_json(
            stream,
            "403 Forbidden",
            "{\"routed\":false,\"error\":\"preferred_worker steering is forbidden on free tier\"}",
        );
        return;
    }

    let model_class = resolve_model_class(&model);
    let requested_max_tokens = extract_json_u64(body, "max_tokens").unwrap_or(512) as u32;
    let prompt_len = extract_json_u64(body, "prompt_chars")
        .map(|n| n as usize)
        .or_else(|| extract_json_string(body, "prompt").map(|p| p.chars().count()))
        .unwrap_or(0);
    let device_session = extract_json_string(body, "device_session")
        .or_else(|| meta.headers.get("x-device-session").cloned())
        .unwrap_or_default();
    let client_fingerprint = extract_json_string(body, "client_fingerprint");
    let client_subnet = derive_ip_subnet(&meta.remote_ip);

    let lease = {
        let mut limiter = app.free_limiter.lock().unwrap();
        match limiter.check_and_consume(
            &client_subnet,
            &device_session,
            model_class,
            requested_max_tokens,
            prompt_len,
            now,
        ) {
            Ok(l) => l,
            Err(FreeGateError::UpgradeRequired { requested_class }) => {
                write_http_json(
                    stream,
                    "402 Payment Required",
                    &format!(
                        "{{\"routed\":false,\"upgrade_required\":true,\"model\":\"{}\",\"requested_class\":\"{requested_class:?}\",\"error\":\"Modello riservato ai piani Starter/Pro\"}}",
                        json_escape(&model)
                    ),
                );
                return;
            }
            Err(FreeGateError::RateLimitExceeded { retry_after_secs }) => {
                let retry_str = retry_after_secs.to_string();
                write_http_json_with_headers(
                    stream,
                    "429 Too Many Requests",
                    &[("Retry-After", retry_str.as_str())],
                    &format!(
                        "{{\"routed\":false,\"rate_limited\":true,\"retry_after_secs\":{retry_after_secs},\"error\":\"Quota free tier esaurita\"}}"
                    ),
                );
                return;
            }
            Err(FreeGateError::PromptTooLong {
                max_chars,
                actual_chars,
            }) => {
                write_http_json(
                    stream,
                    "400 Bad Request",
                    &format!(
                        "{{\"routed\":false,\"error\":\"Prompt troppo lungo ({actual_chars} > {max_chars} char)\"}}"
                    ),
                );
                return;
            }
        }
    };

    let nonce = app.free_nonce.fetch_add(1, Ordering::SeqCst);
    let selected = {
        let guard = app.registry.lock().unwrap();
        select_free_tier_worker(
            &guard.p2p,
            &model,
            model_class,
            None,
            &client_subnet,
            client_fingerprint.as_deref(),
            app.allow_localhost_self_route,
            &app.free_secret,
            nonce,
            MAX_ROUTING_TEMP_C,
            now,
            DEFAULT_PEER_TTL_SECS,
        )
    };

    let worker = match selected {
        Ok(w) => w,
        Err(err) => {
            write_http_json(
                stream,
                "503 Service Unavailable",
                &format!(
                    "{{\"routed\":false,\"model\":\"{}\",\"error\":\"{}\"}}",
                    json_escape(&model),
                    json_escape(&err)
                ),
            );
            return;
        }
    };

    let estimated_cu = (lease.effective_max_tokens as u64).max(1) * model_class.cu_multiplier();
    {
        let mut ledger = app.free_ledger.lock().unwrap();
        ledger.record_free_cu(&worker.worker, &worker.peer_subnet, estimated_cu);
    }

    // Aggiorna o emette cookie anonimo zero-PII `magma_free_ref` (TTL 7 giorni)
    let mut ref_payload = extract_cookie_value(&meta.headers, "magma_free_ref")
        .and_then(|tok| verify_free_ref_token(&app.free_secret, &tok, now).ok())
        .unwrap_or_else(|| FreeRefPayload {
            sid: if device_session.trim().is_empty() {
                format!("free-{now}-{nonce}")
            } else {
                device_session.clone()
            },
            iat: now,
            exp: now.saturating_add(FREE_REF_TTL_SECS),
            touches: Vec::new(),
        });
    ref_payload.touches.push(FreeRefTouch {
        worker: worker.worker.clone(),
        cu: estimated_cu,
    });
    let free_ref_token = sign_free_ref_token(&app.free_secret, &ref_payload);
    let set_cookie = format!(
        "magma_free_ref={free_ref_token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={FREE_REF_TTL_SECS}"
    );

    write_http_json_with_headers(
        stream,
        "200 OK",
        &[("Set-Cookie", set_cookie.as_str())],
        &format!(
            "{{\"routed\":true,\"tier\":\"free\",\"model\":\"{}\",\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"transport\":\"{}\",\"remaining_turns\":{},\"effective_max_tokens\":{},\"reset_at_secs\":{},\"free_ref_token\":\"{}\"}}",
            json_escape(&model),
            json_escape(&worker.worker),
            json_escape(&worker.endpoint),
            json_escape(&worker.gpu),
            worker.transport.as_wire_str(),
            lease.remaining_turns,
            lease.effective_max_tokens,
            lease.reset_at_secs,
            json_escape(&free_ref_token)
        ),
    );
}

fn handle_session_open(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let model = extract_json_string(body, "model").unwrap_or_else(|| "QWEN3_600M_INST_Q4".into());
    let reward_usdt = extract_json_u64(body, "reward_usdt").unwrap_or(10_000_000);

    // 1. Model-Aware Routing Multi-Worker con Failover (Anti-Downgrade + KZ-020 SWRR Fair Routing!)
    let candidates: Vec<PeerRecord> = {
        let mut guard = app.registry.lock().unwrap();
        guard
            .route_for_model_with_failover(&model, now_unix_secs())
            .into_iter()
            .filter(|c| !c.endpoint.is_empty())
            .collect()
    };

    if candidates.is_empty() {
        println!("[TRUST-NODE] SESSION REJECT: nessun Worker idoneo per '{model}' (Anti-Downgrade)");
        write_http_json(
            stream,
            "503 Service Unavailable",
            &format!(
                "{{\"ok\":false,\"model\":\"{}\",\"reason\":\"Nessun worker idoneo per il modello richiesto (downgrade vietato)\"}}",
                json_escape(&model)
            ),
        );
        return;
    }

    // 2. Trust Network Operator apre il Cottimo dal subscriptionPool su Anvil (usando SOLO OPERATOR_PK!)
    let (task_id, tx_dispatch) = if let Some(ledger) = &app.ledger {
        let spec_hash =
            match ledger.keccak(&format!("magma:distributed:{model}:{}", now_unix_secs())) {
                Ok(h) => h,
                Err(e) => {
                    write_http_json(
                        stream,
                        "500 Internal Server Error",
                        &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())),
                    );
                    return;
                }
            };
        match ledger.dispatch_subscription_task(&app.operator_pk, 1, &spec_hash, reward_usdt, 3_600)
        {
            Ok((id, tx)) => {
                println!(
                    "[TRUST-NODE] On-Chain dispatchSubscriptionTask(#{id}, {model}) | tx: {tx}"
                );
                (id, tx)
            }
            Err(e) => {
                write_http_json(
                    stream,
                    "500 Internal Server Error",
                    &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())),
                );
                return;
            }
        }
    } else {
        let mut guard = app.registry.lock().unwrap();
        guard.local_task_counter += 1;
        (guard.local_task_counter, "offchain".into())
    };

    // 3. Inoltra la richiesta di claim con failover automatico sul backup se il primario fallisce
    let claim_payload = format!(
        "{{\"task_id\":{task_id},\"model\":\"{}\"}}",
        json_escape(&model)
    );
    let mut selected: Option<(PeerRecord, String, bool)> = None;
    let mut last_error = String::new();

    for (idx, candidate) in candidates.iter().enumerate() {
        let claim_url = format!("{}/claim", candidate.endpoint.trim_end_matches('/'));
        match http_post_json(&claim_url, &claim_payload) {
            Ok(r) if r.status_code == 200 => {
                let tx_claim = extract_json_string(&r.body, "tx_claim").unwrap_or_default();
                if idx > 0 {
                    println!(
                        "[TRUST-NODE] FAILOVER ATTIVATO su backup #{} -> Worker {} ({})",
                        idx, candidate.worker, candidate.endpoint
                    );
                }
                selected = Some((candidate.clone(), tx_claim, idx > 0));
                break;
            }
            Ok(r) => {
                last_error = format!("Worker {} ha rifiutato claim: {}", candidate.worker, r.body);
                eprintln!("[TRUST-NODE] {last_error}; provo failover...");
            }
            Err(e) => {
                last_error = format!("Worker {} irraggiungibile: {e}", candidate.worker);
                eprintln!("[TRUST-NODE] {last_error}; provo failover...");
            }
        }
    }

    let Some((worker, tx_claim, failover_used)) = selected else {
        write_http_json(
            stream,
            "502 Bad Gateway",
            &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&last_error)),
        );
        return;
    };

    {
        let mut guard = app.registry.lock().unwrap();
        let next_active = guard
            .p2p
            .get(&worker.worker)
            .map(|p| (p.active_jobs.saturating_add(1), p.max_concurrent_jobs))
            .unwrap_or((1, 1));
        guard
            .p2p
            .set_worker_load(&worker.worker, next_active.0, next_active.1);
        guard
            .p2p
            .set_worker_active_model(&worker.worker, model.clone());
        guard.sessions.insert(
            task_id,
            ActiveSession {
                task_id,
                model: model.clone(),
                worker_address: worker.worker.clone(),
                worker_endpoint: worker.endpoint.clone(),
            },
        );
    }

    println!(
        "[TRUST-NODE] SESSION #{task_id} APERTA: {model} -> Worker {} ({}) [failover={failover_used}]",
        worker.worker, worker.endpoint
    );

    write_http_json(
        stream,
        "200 OK",
        &format!(
            "{{\"ok\":true,\"task_id\":{task_id},\"model\":\"{}\",\"worker\":\"{}\",\"worker_endpoint\":\"{}\",\"gpu\":\"{}\",\"transport\":\"{}\",\"failover_used\":{failover_used},\"tx_dispatch\":\"{tx_dispatch}\",\"tx_claim\":\"{tx_claim}\"}}",
            json_escape(&model),
            json_escape(&worker.worker),
            json_escape(&worker.endpoint),
            json_escape(&worker.gpu),
            worker.transport.as_wire_str()
        ),
    );
}

fn handle_session_chat(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let task_id = extract_json_u64(body, "task_id").unwrap_or(0);
    let session = { app.registry.lock().unwrap().sessions.get(&task_id).cloned() };

    let Some(sess) = session else {
        write_http_json(
            stream,
            "404 Not Found",
            "{\"ok\":false,\"error\":\"Sessione non trovata\"}",
        );
        return;
    };

    let infer_url = format!("{}/infer", sess.worker_endpoint.trim_end_matches('/'));
    match http_post_json(&infer_url, body) {
        Ok(resp) if resp.status_code == 200 => write_http_json(stream, "200 OK", &resp.body),
        Ok(resp) => write_http_json(stream, "502 Bad Gateway", &resp.body),
        Err(e) => write_http_json(
            stream,
            "502 Bad Gateway",
            &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e)),
        ),
    }
}

fn handle_session_close(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let task_id = extract_json_u64(body, "task_id").unwrap_or(0);
    let session = {
        let mut guard = app.registry.lock().unwrap();
        let removed = guard.sessions.remove(&task_id);
        if let Some(ref s) = removed {
            if let Some(peer) = guard.p2p.get(&s.worker_address).cloned() {
                guard.p2p.set_worker_load(
                    &s.worker_address,
                    peer.active_jobs.saturating_sub(1),
                    peer.max_concurrent_jobs,
                );
            }
        }
        removed
    };

    let Some(sess) = session else {
        write_http_json(
            stream,
            "404 Not Found",
            "{\"settled\":false,\"error\":\"Sessione non trovata\"}",
        );
        return;
    };

    // 1. Chiede al Worker di firmare `submitResult()` su Anvil (usando SOLO la chiave Worker!)
    let finish_url = format!("{}/finish", sess.worker_endpoint.trim_end_matches('/'));
    let finish_resp = match http_post_json(&finish_url, &format!("{{\"task_id\":{task_id}}}")) {
        Ok(r) if r.status_code == 200 => r,
        Ok(r) => {
            write_http_json(stream, "502 Bad Gateway", &r.body);
            return;
        }
        Err(e) => {
            write_http_json(
                stream,
                "502 Bad Gateway",
                &format!("{{\"settled\":false,\"error\":\"{}\"}}", json_escape(&e)),
            );
            return;
        }
    };

    let result_hash = extract_json_string(&finish_resp.body, "result_hash").unwrap_or_default();
    let tx_submit = extract_json_string(&finish_resp.body, "tx_submit").unwrap_or_default();

    // 2. Trust Network Operator verifica e liquida on-chain (`verifyAndSettle` usando SOLO OPERATOR_PK!)
    let tx_settle = if let Some(ledger) = &app.ledger {
        match ledger.verify_and_settle(&app.operator_pk, task_id) {
            Ok(tx) => {
                println!("[TRUST-NODE] On-Chain verifyAndSettle(#{task_id}) completato | tx: {tx}");
                tx
            }
            Err(e) => {
                write_http_json(
                    stream,
                    "500 Internal Server Error",
                    &format!(
                        "{{\"settled\":false,\"error\":\"{}\"}}",
                        json_escape(&e.to_string())
                    ),
                );
                return;
            }
        }
    } else {
        "offchain".into()
    };

    write_http_json(
        stream,
        "200 OK",
        &format!(
            "{{\"settled\":true,\"task_id\":{task_id},\"result_hash\":\"{result_hash}\",\"tx_submit\":\"{tx_submit}\",\"tx_settle\":\"{tx_settle}\"}}"
        ),
    );
}

fn handle_balances(stream: &mut TcpStream, app: &TrustNodeApp) {
    let Some(ledger) = &app.ledger else {
        write_http_json(
            stream,
            "200 OK",
            "{\"ok\":false,\"error\":\"Ledger offline\"}",
        );
        return;
    };

    let client = ledger.usdt_balance(LocalDevAccounts::CLIENT_ADDR).unwrap_or(0);
    let worker = ledger.usdt_balance(LocalDevAccounts::WORKER_ADDR).unwrap_or(0);
    let operator = ledger
        .usdt_balance(LocalDevAccounts::OPERATOR_ADDR)
        .unwrap_or(0);
    let staker = ledger.usdt_balance(LocalDevAccounts::STAKER_ADDR).unwrap_or(0);
    let treasury = ledger.usdt_balance(LocalDevAccounts::GOV_ADDR).unwrap_or(0);

    write_http_json(
        stream,
        "200 OK",
        &format!(
            "{{\"ok\":true,\"client\":{client},\"worker\":{worker},\"operator\":{operator},\"staker\":{staker},\"treasury\":{treasury},\"client_addr\":\"{}\",\"worker_addr\":\"{}\",\"operator_addr\":\"{}\",\"staker_addr\":\"{}\",\"treasury_addr\":\"{}\"}}",
            LocalDevAccounts::CLIENT_ADDR,
            LocalDevAccounts::WORKER_ADDR,
            LocalDevAccounts::OPERATOR_ADDR,
            LocalDevAccounts::STAKER_ADDR,
            LocalDevAccounts::GOV_ADDR
        ),
    );
}

fn handle_subscribe(stream: &mut TcpStream, app: &TrustNodeApp) {
    let Some(ledger) = &app.ledger else {
        write_http_json(
            stream,
            "503 Service Unavailable",
            "{\"ok\":false,\"error\":\"Ledger offline\"}",
        );
        return;
    };

    match ledger.subscribe_plan(LocalDevAccounts::CLIENT_PK, 1, 10_000_000) {
        Ok(tx) => {
            println!(
                "[TRUST-NODE] UI Demo: Cliente ha acquistato Pass Starter 10.00 mUSDt | tx: {tx}"
            );
            write_http_json(
                stream,
                "200 OK",
                &format!("{{\"ok\":true,\"tx_subscribe\":\"{tx}\"}}"),
            );
        }
        Err(e) => write_http_json(
            stream,
            "500 Internal Server Error",
            &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())),
        ),
    }
}

fn handle_claim_all(stream: &mut TcpStream, app: &TrustNodeApp) {
    let Some(ledger) = &app.ledger else {
        write_http_json(stream, "200 OK", "{\"ok\":false}");
        return;
    };
    let _ = ledger.claim_operator_rewards(LocalDevAccounts::OPERATOR_PK, 1);
    let _ = ledger.claim_staker_rewards(LocalDevAccounts::STAKER_PK, 1);
    let _ = ledger.withdraw_protocol_fees(LocalDevAccounts::GOV_PK);
    write_http_json(stream, "200 OK", "{\"ok\":true}");
}

pub fn parse_heartbeat_json(body: &str, now_secs: u64) -> Result<WorkerRecord, String> {
    let worker_address = extract_json_string(body, "worker").ok_or("campo 'worker' mancante")?;
    let endpoint = extract_json_string(body, "endpoint").unwrap_or_default();
    let gpu_name = extract_json_string(body, "gpu").unwrap_or_else(|| "Unknown GPU".into());
    let max_class = extract_json_string(body, "max_class").unwrap_or_else(|| "None".into());
    let vram_free_mib = extract_json_u64(body, "vram_free_mib").unwrap_or(0);
    let temp_c = extract_json_u64(body, "temp_c").unwrap_or(99) as u32;
    let tok_per_sec = extract_json_f64(body, "tok_per_sec").unwrap_or(0.0);
    let ac_power = extract_json_bool(body, "ac_power").unwrap_or(false);
    let eligible_models = extract_json_string_array(body, "eligible_models");

    Ok(WorkerRecord {
        worker_address,
        endpoint,
        gpu_name,
        vram_free_mib,
        temp_c,
        ac_power,
        max_class,
        tok_per_sec,
        eligible_models,
        last_seen_secs: now_secs,
    })
}

pub fn parse_p2p_heartbeat_json(
    body: &str,
    now_secs: u64,
    fallback_nonce: u64,
    strict_p2p: bool,
) -> Result<(SignedHeartbeat, String), String> {
    let worker = extract_json_string(body, "worker").ok_or("campo 'worker' mancante")?;
    let endpoint = extract_json_string(body, "endpoint").unwrap_or_default();
    let gpu = extract_json_string(body, "gpu").unwrap_or_else(|| "Unknown GPU".into());
    let max_class = extract_json_string(body, "max_class").unwrap_or_else(|| "None".into());
    let vram_free_mib = extract_json_u64(body, "vram_free_mib").unwrap_or(0) as u32;
    let vram_total_mib = extract_json_u64(body, "vram_total_mib")
        .map(|v| v as u32)
        .unwrap_or(vram_free_mib);
    let temp_c = extract_json_u64(body, "temp_c").unwrap_or(99).min(255) as u8;
    let ac_power = extract_json_bool(body, "ac_power").unwrap_or(false);
    let tok_per_sec = extract_json_f64(body, "tok_per_sec").unwrap_or(0.0) as f32;
    let eligible_models = extract_json_string_array(body, "eligible_models");
    let hardware_fingerprint = extract_json_string(body, "hardware_fingerprint").unwrap_or_default();
    let timestamp_secs = if strict_p2p {
        extract_json_u64(body, "timestamp_secs").unwrap_or(0)
    } else {
        extract_json_u64(body, "timestamp_secs").unwrap_or(now_secs)
    };
    let nonce = if strict_p2p {
        extract_json_u64(body, "nonce").unwrap_or(0)
    } else {
        extract_json_u64(body, "nonce").unwrap_or(fallback_nonce)
    };
    let transport = TransportKind::from_wire(
        extract_json_string(body, "transport_mode").as_deref(),
        extract_json_string(body, "relay_url"),
        extract_json_string(body, "peer_id"),
    );
    let signature = extract_json_string(body, "signature").unwrap_or_default();

    Ok((
        SignedHeartbeat {
            worker,
            endpoint,
            gpu,
            vram_total_mib,
            vram_free_mib,
            temp_c,
            ac_power,
            tok_per_sec,
            eligible_models,
            hardware_fingerprint,
            timestamp_secs,
            nonce,
            transport,
            signature,
        },
        max_class,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_matching_model_and_blocks_downgrade() {
        let mut reg = NetworkRegistry::new("Magma Verified Alpha", "Verified", 100_000);
        let json = r#"{"worker":"0xRTX3070","endpoint":"http://127.0.0.1:7800","gpu":"NVIDIA GeForce RTX 3070 Laptop GPU","vram_free_mib":7486,"temp_c":61,"ac_power":true,"max_class":"LaptopGpu","tok_per_sec":50.0,"eligible_models":["QWEN3_600M_INST_Q4", "QWEN3_8B_INST_Q4_K_M"]}"#;
        let rec = parse_heartbeat_json(json, 1_000).unwrap();
        assert_eq!(rec.endpoint, "http://127.0.0.1:7800");
        reg.upsert_worker(rec);

        let routed = reg.route_for_model("QWEN3_8B_INST_Q4_K_M", 1_010);
        assert_eq!(routed.unwrap().worker_address, "0xRTX3070");

        let blocked = reg.route_for_model("GEMMA4_31B_MULTIMODAL_Q4_K_M", 1_010);
        assert!(blocked.is_none());
    }

    #[test]
    fn p2p_registry_routes_with_failover_and_spot_check_quarantine() {
        let mut reg = NetworkRegistry::new("Magma Verified Alpha", "Verified", 100_000);
        let now = 10_000;

        let hb_primary_json = r#"{"worker":"0xPrimary","endpoint":"http://127.0.0.1:7801","gpu":"RTX 4090","vram_total_mib":24576,"vram_free_mib":22000,"temp_c":58,"ac_power":true,"max_class":"Workstation","tok_per_sec":115.0,"eligible_models":["QWEN3_8B_INST_Q4_K_M"],"hardware_fingerprint":"hwfp-p1","timestamp_secs":10000,"nonce":1,"transport_mode":"direct-http","signature":"0xsig1"}"#;
        let hb_backup_json = r#"{"worker":"0xBackup","endpoint":"holepunch://peer-b2","gpu":"RTX 3070","vram_total_mib":8192,"vram_free_mib":7400,"temp_c":60,"ac_power":true,"max_class":"LaptopGpu","tok_per_sec":55.0,"eligible_models":["QWEN3_8B_INST_Q4_K_M"],"hardware_fingerprint":"hwfp-b2","timestamp_secs":10000,"nonce":1,"transport_mode":"holepunch-relay","relay_url":"wss://relay.magma.crypto","peer_id":"peer-b2","signature":"0xsig2"}"#;

        let (hb1, c1) = parse_p2p_heartbeat_json(hb_primary_json, now, 1, true).unwrap();
        let (hb2, c2) = parse_p2p_heartbeat_json(hb_backup_json, now, 1, true).unwrap();
        assert_eq!(hb2.transport.as_wire_str(), "holepunch-relay");

        reg.register_p2p_heartbeat(hb1, c1, true, true, now)
            .unwrap();
        reg.register_p2p_heartbeat(hb2, c2, true, true, now)
            .unwrap();

        let candidates = reg.route_for_model_with_failover("QWEN3_8B_INST_Q4_K_M", now + 5);
        assert_eq!(candidates.len(), 2);
        assert_eq!(candidates[0].worker, "0xPrimary");
        assert_eq!(candidates[1].worker, "0xBackup");

        // Spot-check fallito sul primario -> failover automatico su backup!
        let sc = reg
            .p2p
            .record_spot_check("0xPrimary", "Workstation", "EdgeFast", false)
            .unwrap();
        assert!(!sc.passed);
        assert!(sc.slash_candidate);

        let after_sc = reg.route_for_model_with_failover("QWEN3_8B_INST_Q4_K_M", now + 10);
        assert_eq!(after_sc.len(), 1);
        assert_eq!(after_sc[0].worker, "0xBackup");
    }
}
