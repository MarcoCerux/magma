//! `magma-trust-node`: Server H24 del Trusted Advisor (Trust Network Operator).
//!
//! Responsabilità separate (zero condivisione chiavi):
//! - Detiene SOLO la chiave dell'Operatore (`OPERATOR_PK`) per `dispatchSubscriptionTask` e `verifyAndSettle`.
//! - Riceve gli heartbeat (`POST /heartbeat`) con il Passaporto Hardware + endpoint dei Worker.
//! - Esegue Model-Aware Routing + protezione Anti-Downgrade (`POST /route`, `POST /session/open`).
//! - Inoltra le richieste di inferenza al Worker selezionato (`POST /session/chat`) e
//!   chiude/liquida il cottimo su blockchain alla fine (`POST /session/close`).

use std::collections::HashMap;
use std::env;
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

const CONSOLE_HTML: &str = include_str!("../../../web/index.html");

use magma_core::net_http::{
    extract_json_bool, extract_json_f64, extract_json_string, extract_json_string_array,
    extract_json_u64, http_post_json, json_escape, read_http_request, write_http_json,
};
use magma_ledger::{CastLedger, LocalDevAccounts};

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
            sessions: HashMap::new(),
            local_task_counter: 100,
        }
    }

    pub fn upsert_worker(&mut self, record: WorkerRecord) {
        self.workers.insert(record.worker_address.clone(), record);
    }

    pub fn route_for_model(&self, model_id: &str, now_secs: u64) -> Option<&WorkerRecord> {
        self.workers
            .values()
            .filter(|w| now_secs.saturating_sub(w.last_seen_secs) <= 180)
            .filter(|w| w.ac_power && w.temp_c <= 78)
            .filter(|w| w.eligible_models.iter().any(|m| m == model_id))
            .max_by(|a, b| {
                let score_a = a.tok_per_sec - (a.temp_c as f64 * 0.2);
                let score_b = b.tok_per_sec - (b.temp_c as f64 * 0.2);
                score_a.total_cmp(&score_b)
            })
    }
}

struct TrustNodeApp {
    registry: Mutex<NetworkRegistry>,
    ledger: Option<CastLedger>,
    operator_pk: String,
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

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn main() {
    let bind_addr = env::var("MAGMA_TRUST_BIND").unwrap_or_else(|_| "127.0.0.1:7700".into());
    let ledger = build_optional_ledger();
    let onchain_label = if ledger.is_some() { "ANVIL ON-CHAIN ATTIVO" } else { "OFF-CHAIN" };

    let app = Arc::new(TrustNodeApp {
        registry: Mutex::new(NetworkRegistry::new("Magma Verified Alpha", "Verified", 100_000)),
        ledger,
        operator_pk: LocalDevAccounts::OPERATOR_PK.to_string(),
    });

    let listener = TcpListener::bind(&bind_addr).expect("Impossibile avviare Trust Node TcpListener");
    println!("==================================================================");
    println!("  MAGMA TRUST NETWORK NODE H24  |  http://{bind_addr}");
    println!("  Network: Magma Verified Alpha (Tier: Verified | Stake: 100k USDt)");
    println!("  Settlement: {onchain_label}");
    println!("==================================================================");
    println!("  Endpoints: /health, /workers, /heartbeat, /route,");
    println!("             /session/open, /session/chat, /session/close\n");

    for stream in listener.incoming() {
        if let Ok(stream) = stream {
            let app_ref = Arc::clone(&app);
            thread::spawn(move || handle_connection(stream, app_ref));
        }
    }
}

fn handle_connection(mut stream: TcpStream, app: Arc<TrustNodeApp>) {
    let (method, path, body) = match read_http_request(&mut stream) {
        Ok(v) => v,
        Err(_) => return,
    };

    match (method.as_str(), path.as_str()) {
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
                    "{{\"status\":\"ok\",\"network\":\"{}\",\"tier\":\"{}\",\"stake_usdt\":{},\"workers_online\":{}}}",
                    guard.network_name,
                    guard.tier,
                    guard.stake_usdt,
                    guard.workers.len()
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
                        w.worker_address, w.endpoint, w.gpu_name, w.vram_free_mib, w.temp_c, w.max_class, w.tok_per_sec
                    )
                })
                .collect();
            write_http_json(&mut stream, "200 OK", &format!("[{}]", items.join(",")));
        }
        ("POST", "/heartbeat") => match parse_heartbeat_json(&body, now_unix_secs()) {
            Ok(rec) => {
                println!(
                    "[TRUST-NODE] HEARTBEAT Worker {} ({}) | {} | VRAM {} MiB | {}°C | {} modelli",
                    rec.worker_address,
                    rec.endpoint,
                    rec.gpu_name,
                    rec.vram_free_mib,
                    rec.temp_c,
                    rec.eligible_models.len()
                );
                let worker_id = rec.worker_address.clone();
                let count = rec.eligible_models.len();
                app.registry.lock().unwrap().upsert_worker(rec);
                write_http_json(
                    &mut stream,
                    "200 OK",
                    &format!("{{\"accepted\":true,\"worker\":\"{worker_id}\",\"eligible_models_count\":{count}}}"),
                );
            }
            Err(err) => write_http_json(
                &mut stream,
                "400 Bad Request",
                &format!("{{\"accepted\":false,\"error\":\"{}\"}}", json_escape(&err)),
            ),
        },
        ("POST", "/route") => {
            let model_id = extract_json_string(&body, "model").unwrap_or_default();
            let guard = app.registry.lock().unwrap();
            match guard.route_for_model(&model_id, now_unix_secs()) {
                Some(w) => write_http_json(
                    &mut stream,
                    "200 OK",
                    &format!(
                        "{{\"routed\":true,\"model\":\"{model_id}\",\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"temp_c\":{},\"tok_per_sec\":{:.1}}}",
                        w.worker_address, w.endpoint, w.gpu_name, w.temp_c, w.tok_per_sec
                    ),
                ),
                None => write_http_json(
                    &mut stream,
                    "503 Service Unavailable",
                    &format!(
                        "{{\"routed\":false,\"model\":\"{model_id}\",\"reason\":\"Nessun worker online soddisfa i requisiti hardware per questo modello (downgrade vietato)\"}}"
                    ),
                ),
            }
        }
        ("POST", "/session/open") => handle_session_open(&mut stream, &body, &app),
        ("POST", "/session/chat") => handle_session_chat(&mut stream, &body, &app),
        ("POST", "/session/close") => handle_session_close(&mut stream, &body, &app),
        _ => write_http_json(&mut stream, "404 Not Found", "{\"error\":\"Endpoint non trovato\"}"),
    }
}

fn handle_session_open(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let model = extract_json_string(body, "model").unwrap_or_else(|| "QWEN3_600M_INST_Q4".into());
    let reward_usdt = extract_json_u64(body, "reward_usdt").unwrap_or(10_000_000);

    // 1. Model-Aware Routing (Anti-Downgrade!)
    let chosen = {
        let guard = app.registry.lock().unwrap();
        guard.route_for_model(&model, now_unix_secs()).cloned()
    };

    let Some(worker) = chosen else {
        println!("[TRUST-NODE] SESSION REJECT: nessun Worker idoneo per '{model}' (Anti-Downgrade)");
        write_http_json(
            stream,
            "503 Service Unavailable",
            &format!(
                "{{\"ok\":false,\"model\":\"{model}\",\"reason\":\"Nessun worker idoneo per il modello richiesto (downgrade vietato)\"}}"
            ),
        );
        return;
    };

    if worker.endpoint.is_empty() {
        write_http_json(
            stream,
            "503 Service Unavailable",
            "{\"ok\":false,\"reason\":\"Worker selezionato non ha esposto un endpoint daemon\"}",
        );
        return;
    }

    // 2. Trust Network Operator apre il Cottimo dal subscriptionPool su Anvil (usando SOLO OPERATOR_PK!)
    let (task_id, tx_dispatch) = if let Some(ledger) = &app.ledger {
        let spec_hash = match ledger.keccak(&format!("magma:distributed:{model}:{}", now_unix_secs())) {
            Ok(h) => h,
            Err(e) => {
                write_http_json(stream, "500 Internal Server Error", &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
                return;
            }
        };
        match ledger.dispatch_subscription_task(&app.operator_pk, 1, &spec_hash, reward_usdt, 3_600) {
            Ok((id, tx)) => {
                println!("[TRUST-NODE] On-Chain dispatchSubscriptionTask(#{id}, {model}) | tx: {tx}");
                (id, tx)
            }
            Err(e) => {
                write_http_json(stream, "500 Internal Server Error", &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
                return;
            }
        }
    } else {
        let mut guard = app.registry.lock().unwrap();
        guard.local_task_counter += 1;
        (guard.local_task_counter, "offchain".into())
    };

    // 3. Inoltra la richiesta di claim al Worker remoto (`POST <worker>/claim`)
    let claim_url = format!("{}/claim", worker.endpoint.trim_end_matches('/'));
    let claim_payload = format!("{{\"task_id\":{task_id},\"model\":\"{}\"}}", json_escape(&model));
    let claim_resp = match http_post_json(&claim_url, &claim_payload) {
        Ok(r) if r.status_code == 200 => r,
        Ok(r) => {
            write_http_json(stream, "502 Bad Gateway", &format!("{{\"ok\":false,\"error\":\"Worker ha rifiutato claim: {}\"}}", json_escape(&r.body)));
            return;
        }
        Err(e) => {
            write_http_json(stream, "502 Bad Gateway", &format!("{{\"ok\":false,\"error\":\"{}\"}}", json_escape(&e)));
            return;
        }
    };

    let tx_claim = extract_json_string(&claim_resp.body, "tx_claim").unwrap_or_default();

    app.registry.lock().unwrap().sessions.insert(
        task_id,
        ActiveSession {
            task_id,
            model: model.clone(),
            worker_address: worker.worker_address.clone(),
            worker_endpoint: worker.endpoint.clone(),
        },
    );

    println!(
        "[TRUST-NODE] SESSION #{task_id} APERTA: {model} -> Worker {} ({})",
        worker.worker_address, worker.endpoint
    );

    write_http_json(
        stream,
        "200 OK",
        &format!(
            "{{\"ok\":true,\"task_id\":{task_id},\"model\":\"{model}\",\"worker\":\"{}\",\"worker_endpoint\":\"{}\",\"gpu\":\"{}\",\"tx_dispatch\":\"{tx_dispatch}\",\"tx_claim\":\"{tx_claim}\"}}",
            worker.worker_address,
            worker.endpoint,
            json_escape(&worker.gpu_name)
        ),
    );
}

fn handle_session_chat(stream: &mut TcpStream, body: &str, app: &TrustNodeApp) {
    let task_id = extract_json_u64(body, "task_id").unwrap_or(0);
    let session = { app.registry.lock().unwrap().sessions.get(&task_id).cloned() };

    let Some(sess) = session else {
        write_http_json(stream, "404 Not Found", "{\"ok\":false,\"error\":\"Sessione non trovata\"}");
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
    let session = { app.registry.lock().unwrap().sessions.remove(&task_id) };

    let Some(sess) = session else {
        write_http_json(stream, "404 Not Found", "{\"settled\":false,\"error\":\"Sessione non trovata\"}");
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
            write_http_json(stream, "502 Bad Gateway", &format!("{{\"settled\":false,\"error\":\"{}\"}}", json_escape(&e)));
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
                write_http_json(stream, "500 Internal Server Error", &format!("{{\"settled\":false,\"error\":\"{}\"}}", json_escape(&e.to_string())));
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
        write_http_json(stream, "200 OK", "{\"ok\":false,\"error\":\"Ledger offline\"}");
        return;
    };

    let client = ledger.usdt_balance(LocalDevAccounts::CLIENT_ADDR).unwrap_or(0);
    let worker = ledger.usdt_balance(LocalDevAccounts::WORKER_ADDR).unwrap_or(0);
    let operator = ledger.usdt_balance(LocalDevAccounts::OPERATOR_ADDR).unwrap_or(0);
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
        write_http_json(stream, "503 Service Unavailable", "{\"ok\":false,\"error\":\"Ledger offline\"}");
        return;
    };

    match ledger.subscribe_plan(LocalDevAccounts::CLIENT_PK, 1, 10_000_000) {
        Ok(tx) => {
            println!("[TRUST-NODE] UI Demo: Cliente ha acquistato Pass Starter 10.00 mUSDt | tx: {tx}");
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
}
