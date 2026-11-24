//! `magma-chat`: Client End-to-End di Magma (`magma.crypto`).
//!
//! Modalità:
//! - `--distributed`: vero flusso multi-nodo separato!
//!   `magma-chat` (Client) -> `magma-trust-node` (:7700) -> `magma-worker` (:7800, RTX 3070) -> `QVAC` (:11435)
//!   + settlement on-chain su `Anvil` (:8545) con chiavi separate per ogni ruolo!
//! - Default (monolitico locale): compatibilità con `run-e2e-demo.ps1`.

use std::env;
use std::io::{self, Write};
use std::path::PathBuf;

use magma_core::net_http::{
    extract_json_string, extract_json_u64, http_get, http_post_json, json_escape,
};
use magma_core::policy::{evaluate_offer, HitlPolicy, PreflightDecision, TaskOffer};
use magma_core::subscription::{SubscriptionPlan, UserSubscription, WorkloadKind};
use magma_core::tokenomics::{format_usdt, TrustTier, MICRO_USDT_PER_UNIT};
use magma_ledger::{CastLedger, LocalDevAccounts};
use magma_qvac::{ComputeBackend, QvacHttpBackend};
use magma_telemetry::read_nvidia_snapshot;

fn main() {
    let args: Vec<String> = env::args().collect();
    let demo_mode = args.iter().any(|a| a == "--demo");
    let distributed_mode = args.iter().any(|a| a == "--distributed");

    let rpc_url = env::var("MAGMA_RPC_URL").unwrap_or_else(|_| "http://127.0.0.1:8545".into());
    let usdt_addr = env::var("MAGMA_USDT_ADDR").expect("Imposta MAGMA_USDT_ADDR");
    let escrow_addr = env::var("MAGMA_ESCROW_ADDR").expect("Imposta MAGMA_ESCROW_ADDR");
    let cast_bin = env::var("MAGMA_CAST_BIN")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r".tools\foundry\cast.exe"));

    let ledger = CastLedger::new(cast_bin, rpc_url, usdt_addr, escrow_addr);

    if distributed_mode {
        run_distributed_client(&ledger, demo_mode);
    } else {
        run_local_client(&ledger, demo_mode);
    }
}

/// Vero Client distribuito: NON tocca QVAC e NON firma transazioni Worker/Operator!
/// Parla SOLO col proprio wallet Client su Anvil + via HTTP con `magma-trust-node` (:7700).
fn run_distributed_client(ledger: &CastLedger, demo_mode: bool) {
    let trust_url = env::var("MAGMA_TRUST_URL").unwrap_or_else(|_| "http://127.0.0.1:7700".into());
    let trust_base = trust_url.trim_end_matches('/');

    println!("==================================================================");
    println!("  MAGMA DISTRIBUTED E2E  |  5 Processi Separati in Rete");
    println!("  Client -> Trust Node ({trust_base}) -> Worker (RTX 3070) -> QVAC -> Anvil");
    println!("==================================================================\n");

    // 1. Verifica stato del Trust Node H24
    let health = http_get(&format!("{trust_base}/health")).expect("Trust Node non raggiungibile");
    println!("[1/6] Trust Node H24 ONLINE: {}", health.body);

    // 2. Test Anti-Downgrade LIVE: proviamo a chiedere un modello Class L (31B) che nessun laptop regge!
    println!("\n[2/6] Test Protezione Anti-Model-Downgrade (richiesta GEMMA4_31B_MULTIMODAL_Q4_K_M):");
    let bad_req = "{\"model\":\"GEMMA4_31B_MULTIMODAL_Q4_K_M\",\"reward_usdt\":10000000}";
    let bad_resp = http_post_json(&format!("{trust_base}/session/open"), bad_req).unwrap();
    println!("      -> HTTP {} | {}", bad_resp.status_code, bad_resp.body);

    // 3. Saldi ON-CHAIN PRIMA
    let before_client = ledger.usdt_balance(LocalDevAccounts::CLIENT_ADDR).unwrap();
    let before_worker = ledger.usdt_balance(LocalDevAccounts::WORKER_ADDR).unwrap();
    let before_op = ledger.usdt_balance(LocalDevAccounts::OPERATOR_ADDR).unwrap();
    let before_staker = ledger.usdt_balance(LocalDevAccounts::STAKER_ADDR).unwrap();
    let before_treasury = ledger.usdt_balance(LocalDevAccounts::GOV_ADDR).unwrap();

    println!("\n[3/6] Saldi mUSDt ON-CHAIN (PRIMA):");
    println!("      Cliente        : {}", format_usdt(before_client));
    println!("      Worker (GPU)   : {}", format_usdt(before_worker));
    println!("      Operatore TN   : {}", format_usdt(before_op));
    println!("      Staker USDt    : {}", format_usdt(before_staker));
    println!("      Treasury Magma : {}", format_usdt(before_treasury));

    // 4. Cliente acquista il Piano Starter (10.00 mUSDt) con la PROPRIA chiave CLIENT_PK
    let plan_price = 10 * MICRO_USDT_PER_UNIT;
    let tx_sub = ledger
        .subscribe_plan(LocalDevAccounts::CLIENT_PK, 1, plan_price)
        .expect("subscribe_plan fallito");
    println!("\n[4/6] Cliente firma subscribe(Starter 10.00 mUSDt) | tx: {tx_sub}");

    // Chiede al Trust Node di aprire la sessione su modello QWEN3_600M_INST_Q4:
    // - Trust Node sceglie il Worker idoneo (RTX 3070), firma dispatchSubscriptionTask() con OPERATOR_PK
    // - Trust Node chiama POST http://127.0.0.1:7800/claim -> Worker fa Pre-Flight + firma claimTask() con WORKER_PK!
    let open_payload = format!(
        "{{\"model\":\"QWEN3_600M_INST_Q4\",\"reward_usdt\":{plan_price}}}"
    );
    let open_resp = http_post_json(&format!("{trust_base}/session/open"), &open_payload)
        .expect("POST /session/open fallito");
    if open_resp.status_code != 200 {
        eprintln!("[ERRORE] Apertura sessione fallita: {}", open_resp.body);
        std::process::exit(1);
    }

    let task_id = extract_json_u64(&open_resp.body, "task_id").expect("task_id mancante");
    let worker_addr = extract_json_string(&open_resp.body, "worker").unwrap_or_default();
    let worker_ep = extract_json_string(&open_resp.body, "worker_endpoint").unwrap_or_default();
    let gpu = extract_json_string(&open_resp.body, "gpu").unwrap_or_default();
    let tx_disp = extract_json_string(&open_resp.body, "tx_dispatch").unwrap_or_default();
    let tx_claim = extract_json_string(&open_resp.body, "tx_claim").unwrap_or_default();

    println!("      -> Trust Node ha instradato Cottimo #{task_id} -> Worker {worker_addr} ({worker_ep} | {gpu})");
    println!("      -> On-Chain dispatch (Operator PK): {tx_disp}");
    println!("      -> On-Chain claim    (Worker PK)  : {tx_claim}");

    // 5. Chat distribuita: Client -> Trust Node -> Worker Daemon -> Tether QVAC!
    let plan = SubscriptionPlan::example_consumer_starter(1, 1);
    let mut sub = UserSubscription::activate(1, LocalDevAccounts::CLIENT_ADDR, plan, 1_000);
    let system_prompt =
        "Sei l'assistente AI distribuito di Magma su Tether QVAC. Rispondi in italiano in max 3 frasi.";
    let mut total_tokens_used = 0u64;

    println!("\n[5/6] CHAT DISTRIBUITA ATTIVA (Quota: {} CU | Comandi: /code, /chat, /chiudi)", sub.total_available_cu());

    if demo_mode {
        let turns = [
            (WorkloadKind::InteractiveChat, "Ciao! Spiegami in due frasi perché un nodo Worker decentralizzato deve fare il controllo termico GPU."),
            (WorkloadKind::CodingAgent, "Scrivi una struct Rust chiamata Heartbeat con i campi gpu_name String e temp_c u32."),
        ];
        for (kind, prompt) in turns {
            println!("\n  [Client | {kind:?}] > {prompt}");
            let req = format!(
                "{{\"task_id\":{task_id},\"system\":\"{}\",\"prompt\":\"{}\"}}",
                json_escape(system_prompt),
                json_escape(prompt)
            );
            let resp = http_post_json(&format!("{trust_base}/session/chat"), &req)
                .expect("POST /session/chat fallito");
            let content = extract_json_string(&resp.body, "content").unwrap_or_default();
            let model = extract_json_string(&resp.body, "model").unwrap_or_default();
            let tok = extract_json_u64(&resp.body, "total_tokens").unwrap_or(1);
            let ms = extract_json_u64(&resp.body, "elapsed_ms").unwrap_or(0);
            let temp = extract_json_u64(&resp.body, "gpu_temp_c").unwrap_or(0);

            let cu_cost = sub.consume(kind, tok.max(1), 1_100).unwrap();
            total_tokens_used += tok;

            println!("  [TrustNode -> Worker -> QVAC ({model}) | {ms} ms | GPU {temp} °C] > {content}");
            println!(
                "  [Metering] Token reali: {tok} | Peso {:?} ({}x) = -{cu_cost} CU | Rimaste: {} CU",
                kind,
                kind.default_cu_weight(),
                sub.total_available_cu()
            );
        }
    } else {
        let stdin = io::stdin();
        let mut current_kind = WorkloadKind::InteractiveChat;
        loop {
            print!("\n  [Tu | {:?} | {} CU rimaste] > ", current_kind, sub.total_available_cu());
            io::stdout().flush().unwrap();

            let mut line = String::new();
            if stdin.read_line(&mut line).unwrap() == 0 {
                break;
            }
            let input = line.trim();
            if input.is_empty() {
                continue;
            }
            if input == "/chiudi" || input == "/exit" {
                break;
            }
            if input == "/code" {
                current_kind = WorkloadKind::CodingAgent;
                println!("  -> Modalità passata a CodingAgent (peso 5x CU).");
                continue;
            }
            if input == "/chat" {
                current_kind = WorkloadKind::InteractiveChat;
                println!("  -> Modalità passata a InteractiveChat (peso 1x CU).");
                continue;
            }

            let req = format!(
                "{{\"task_id\":{task_id},\"system\":\"{}\",\"prompt\":\"{}\"}}",
                json_escape(system_prompt),
                json_escape(input)
            );
            match http_post_json(&format!("{trust_base}/session/chat"), &req) {
                Ok(resp) if resp.status_code == 200 => {
                    let content = extract_json_string(&resp.body, "content").unwrap_or_default();
                    let tok = extract_json_u64(&resp.body, "total_tokens").unwrap_or(1);
                    let ms = extract_json_u64(&resp.body, "elapsed_ms").unwrap_or(0);
                    let temp = extract_json_u64(&resp.body, "gpu_temp_c").unwrap_or(0);
                    match sub.consume(current_kind, tok.max(1), 1_100) {
                        Ok(cu_cost) => {
                            total_tokens_used += tok;
                            println!("\n  [Worker -> QVAC | {ms} ms | GPU {temp} °C] > {content}");
                            println!(
                                "  [Metering] Token reali: {tok} | -{cu_cost} CU | Rimaste: {} CU",
                                sub.total_available_cu()
                            );
                        }
                        Err(e) => {
                            println!("  [QUOTA] {e}");
                            break;
                        }
                    }
                }
                Ok(resp) => {
                    eprintln!("  [ERRORE RETE] HTTP {}: {}", resp.status_code, resp.body);
                    break;
                }
                Err(e) => {
                    eprintln!("  [ERRORE RETE] {e}");
                    break;
                }
            }
        }
    }

    // 6. Chiusura sessione distribuita:
    //    Trust Node chiede al Worker `POST /finish` (Worker firma submitResult con WORKER_PK)
    //    poi Trust Node firma `verifyAndSettle()` con OPERATOR_PK!
    println!("\n[6/6] CHIUSURA SESSIONE DISTRIBUITA & SETTLEMENT ON-CHAIN...");
    let close_resp = http_post_json(
        &format!("{trust_base}/session/close"),
        &format!("{{\"task_id\":{task_id}}}"),
    )
    .expect("POST /session/close fallito");

    let result_hash = extract_json_string(&close_resp.body, "result_hash").unwrap_or_default();
    let tx_submit = extract_json_string(&close_resp.body, "tx_submit").unwrap_or_default();
    let tx_settle = extract_json_string(&close_resp.body, "tx_settle").unwrap_or_default();

    println!(
        "      Sessione chiusa: {total_tokens_used} token reali | {} CU usate su 10.000 CU.",
        sub.total_consumed_cu
    );
    println!("      -> Worker submitResult (Worker PK)   : hash={result_hash} | tx: {tx_submit}");
    println!("      -> TrustNode settle    (Operator PK) : tx: {tx_settle}");

    // Incasso reward on-chain di Operatore, Staker e Treasury per verificare i saldi finali
    ledger.claim_operator_rewards(LocalDevAccounts::OPERATOR_PK, 1).unwrap();
    ledger.claim_staker_rewards(LocalDevAccounts::STAKER_PK, 1).unwrap();
    ledger.withdraw_protocol_fees(LocalDevAccounts::GOV_PK).unwrap();

    print_final_balances(ledger, before_client, before_worker, before_op, before_staker, before_treasury);
}

fn run_local_client(ledger: &CastLedger, demo_mode: bool) {
    let qvac_url = env::var("MAGMA_QVAC_URL").unwrap_or_else(|_| "http://127.0.0.1:11435".into());
    let qvac = QvacHttpBackend::new(qvac_url);

    println!("==================================================================");
    println!("  MAGMA END-TO-END LIVE  |  QVAC Local LLM + Anvil EVM + mUSDt");
    println!("==================================================================\n");

    let status = qvac.health_check().expect("QVAC runtime non raggiungibile");
    println!("[1/6] QVAC Runtime ONLINE: {status}");

    let hw = read_nvidia_snapshot(50.0).expect("Lettura nvidia-smi fallita");
    println!(
        "[2/6] Pre-Flight GPU LIVE: {} | VRAM libera {} MiB | Temp {} °C | AC: {}",
        hw.gpu_name, hw.vram_free_mib, hw.gpu_temp_celsius, hw.on_ac_power
    );

    let policy = HitlPolicy::default();
    let offer = TaskOffer {
        task_id: 1,
        network_name: "Magma Verified Alpha".into(),
        tier: TrustTier::Verified,
        model_name: "QVAC Local GGUF".into(),
        required_vram_mib: 1_500,
        work_units: 50_000,
        lease_duration_secs: 3_600,
        net_worker_reward_micro_usdt: 8 * MICRO_USDT_PER_UNIT,
        is_bounty: false,
    };

    if let PreflightDecision::Reject { reason } = evaluate_offer(&hw, &offer, &policy) {
        eprintln!("HITL Policy -> [REJECT] {reason}");
        std::process::exit(1);
    }

    let before_client = ledger.usdt_balance(LocalDevAccounts::CLIENT_ADDR).unwrap();
    let before_worker = ledger.usdt_balance(LocalDevAccounts::WORKER_ADDR).unwrap();
    let before_op = ledger.usdt_balance(LocalDevAccounts::OPERATOR_ADDR).unwrap();
    let before_staker = ledger.usdt_balance(LocalDevAccounts::STAKER_ADDR).unwrap();
    let before_treasury = ledger.usdt_balance(LocalDevAccounts::GOV_ADDR).unwrap();

    let plan_price = 10 * MICRO_USDT_PER_UNIT;
    ledger.subscribe_plan(LocalDevAccounts::CLIENT_PK, 1, plan_price).unwrap();
    let spec_hash = ledger.keccak("magma:qvac:chat-session-1").unwrap();
    let (task_id, _) = ledger
        .dispatch_subscription_task(LocalDevAccounts::OPERATOR_PK, 1, &spec_hash, plan_price, 3_600)
        .unwrap();
    ledger.claim_task(LocalDevAccounts::WORKER_PK, task_id).unwrap();

    let plan = SubscriptionPlan::example_consumer_starter(1, 1);
    let mut sub = UserSubscription::activate(1, LocalDevAccounts::CLIENT_ADDR, plan, 1_000);
    let system_prompt = "Sei l'assistente AI locale di Magma su Tether QVAC. Rispondi in italiano in max 3 frasi.";
    let mut transcript = String::new();

    if demo_mode {
        let reply = qvac.chat(system_prompt, "Ciao! Chi sei?").unwrap();
        sub.consume(WorkloadKind::InteractiveChat, reply.total_tokens.max(1), 1_100).unwrap();
        transcript.push_str(&reply.content);
    }

    let result_hash = ledger.keccak(&transcript).unwrap();
    ledger.submit_result(LocalDevAccounts::WORKER_PK, task_id, &result_hash).unwrap();
    ledger.verify_and_settle(LocalDevAccounts::OPERATOR_PK, task_id).unwrap();
    ledger.claim_operator_rewards(LocalDevAccounts::OPERATOR_PK, 1).unwrap();
    ledger.claim_staker_rewards(LocalDevAccounts::STAKER_PK, 1).unwrap();
    ledger.withdraw_protocol_fees(LocalDevAccounts::GOV_PK).unwrap();

    print_final_balances(ledger, before_client, before_worker, before_op, before_staker, before_treasury);
}

fn print_final_balances(
    ledger: &CastLedger,
    before_client: u64,
    before_worker: u64,
    before_op: u64,
    before_staker: u64,
    before_treasury: u64,
) {
    let after_client = ledger.usdt_balance(LocalDevAccounts::CLIENT_ADDR).unwrap();
    let after_worker = ledger.usdt_balance(LocalDevAccounts::WORKER_ADDR).unwrap();
    let after_op = ledger.usdt_balance(LocalDevAccounts::OPERATOR_ADDR).unwrap();
    let after_staker = ledger.usdt_balance(LocalDevAccounts::STAKER_ADDR).unwrap();
    let after_treasury = ledger.usdt_balance(LocalDevAccounts::GOV_ADDR).unwrap();

    println!("\n==================================================================");
    println!("  BILANCIO ON-CHAIN FINALE (Anvil EVM - MockUSDT 6 decimali)");
    println!("==================================================================");
    println!(
        "  Cliente (Abbonato)  : {}  (delta: -{})",
        format_usdt(after_client),
        format_usdt(before_client - after_client)
    );
    println!(
        "  Worker (RTX 3070)   : {}  (delta: +{}  -> 80.0%)",
        format_usdt(after_worker),
        format_usdt(after_worker - before_worker)
    );
    println!(
        "  Operatore TN (H24)  : {}  (delta: +{}  -> 9.0% comm + 1.6% self-bond)",
        format_usdt(after_op),
        format_usdt(after_op - before_op)
    );
    println!(
        "  Staker USDt (80%)   : {}  (delta: +{}  -> 6.4% real yield)",
        format_usdt(after_staker),
        format_usdt(after_staker - before_staker)
    );
    println!(
        "  Treasury magma.cr.. : {}  (delta: +{}  -> 3.0% protocol/gas)",
        format_usdt(after_treasury),
        format_usdt(after_treasury - before_treasury)
    );
    println!("==================================================================");
}
