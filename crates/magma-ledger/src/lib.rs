//! `magma-ledger`: adapter EVM per interagire davvero con `MagmaComputeEscrow.sol` e `MockUSDT.sol`
//! su rete locale Anvil (o Sepolia), usando chiavi BIP-39 compatibili con Tether WDK.

use std::fmt;
use std::path::PathBuf;
use std::process::Command;

use magma_core::task::MicroUsdt;

#[derive(Debug, Clone)]
pub enum LedgerError {
    CommandFailed(String),
    ParseError(String),
}

impl fmt::Display for LedgerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LedgerError::CommandFailed(msg) => write!(f, "Errore transazione EVM: {msg}"),
            LedgerError::ParseError(msg) => write!(f, "Errore parsing risposta EVM: {msg}"),
        }
    }
}

impl std::error::Error for LedgerError {}

/// Account deterministici Anvil (BIP-39 devnet locale — SOLO per test!).
pub struct LocalDevAccounts;

impl LocalDevAccounts {
    pub const GOV_ADDR: &'static str = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
    pub const GOV_PK: &'static str =
        "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

    pub const OPERATOR_ADDR: &'static str = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
    pub const OPERATOR_PK: &'static str =
        "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

    pub const STAKER_ADDR: &'static str = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
    pub const STAKER_PK: &'static str =
        "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

    pub const WORKER_ADDR: &'static str = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
    pub const WORKER_PK: &'static str =
        "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6";

    pub const CLIENT_ADDR: &'static str = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
    pub const CLIENT_PK: &'static str =
        "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a";
}

/// Client concreto verso Anvil / Sepolia tramite Foundry `cast.exe`.
#[derive(Debug, Clone)]
pub struct CastLedger {
    pub cast_bin: PathBuf,
    pub rpc_url: String,
    pub usdt_address: String,
    pub escrow_address: String,
}

impl CastLedger {
    pub fn new(
        cast_bin: impl Into<PathBuf>,
        rpc_url: impl Into<String>,
        usdt_address: impl Into<String>,
        escrow_address: impl Into<String>,
    ) -> Self {
        Self {
            cast_bin: cast_bin.into(),
            rpc_url: rpc_url.into(),
            usdt_address: usdt_address.into(),
            escrow_address: escrow_address.into(),
        }
    }

    /// Legge il saldo ERC-20 `MockUSDT` on-chain di un indirizzo.
    pub fn usdt_balance(&self, owner: &str) -> Result<MicroUsdt, LedgerError> {
        let out = self.cast_call(&self.usdt_address, "balanceOf(address)(uint256)", &[owner])?;
        parse_cast_uint(&out)
    }

    /// Legge l'id del prossimo task (`nextTaskId`) dal contratto Escrow.
    pub fn next_task_id(&self) -> Result<u64, LedgerError> {
        let out = self.cast_call(&self.escrow_address, "nextTaskId()(uint256)", &[])?;
        parse_cast_uint(&out)
    }

    /// Legge i reward pendenti di uno Staker sul Trust Network.
    pub fn pending_staker_rewards(
        &self,
        network_id: u64,
        staker: &str,
    ) -> Result<MicroUsdt, LedgerError> {
        let net_str = network_id.to_string();
        let out = self.cast_call(
            &self.escrow_address,
            "pendingStakerRewards(uint256,address)(uint256)",
            &[&net_str, staker],
        )?;
        parse_cast_uint(&out)
    }

    /// Deriva un indirizzo EVM deterministico BIP-39/BIP-44 (`m/44'/60'/0'/0/{index}`)
    /// compatibile 1:1 con Tether WDK (`@tetherto/wdk-wallet-evm`), senza loggare mai la mnemonica.
    pub fn derive_wdk_address(&self, mnemonic: &str, index: u32) -> Result<String, LedgerError> {
        let trimmed = mnemonic.trim();
        if trimmed.is_empty() {
            return Err(LedgerError::ParseError(
                "Mnemonica BIP-39 vuota".to_string(),
            ));
        }
        let idx_str = index.to_string();
        let output = Command::new(&self.cast_bin)
            .args([
                "wallet",
                "address",
                "--mnemonic",
                trimmed,
                "--mnemonic-index",
                &idx_str,
            ])
            .output()
            .map_err(|e| LedgerError::CommandFailed(e.to_string()))?;
        if !output.status.success() {
            return Err(LedgerError::CommandFailed(
                "cast wallet address fallito (verifica formato mnemonica BIP-39)".to_string(),
            ));
        }
        let addr = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !addr.starts_with("0x") || addr.len() != 42 {
            return Err(LedgerError::ParseError(format!(
                "Indirizzo EVM derivato non valido: '{addr}'"
            )));
        }
        Ok(addr)
    }

    /// Calcola `keccak256` deterministico di una stringa (per `specHash` / `resultHash`).
    pub fn keccak(&self, text: &str) -> Result<String, LedgerError> {
        let output = Command::new(&self.cast_bin)
            .args(["keccak", text])
            .output()
            .map_err(|e| LedgerError::CommandFailed(e.to_string()))?;
        if !output.status.success() {
            return Err(LedgerError::CommandFailed(
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    /// Firma un messaggio heartbeat canonico in formato EIP-191 (`cast wallet sign`),
    /// senza mai loggare né esporre la chiave privata in caso di errore.
    pub fn sign_heartbeat_payload(
        &self,
        private_key: &str,
        message: &str,
    ) -> Result<String, LedgerError> {
        let pk = private_key.trim();
        if pk.is_empty() {
            return Err(LedgerError::ParseError(
                "Chiave privata vuota per firma heartbeat".to_string(),
            ));
        }
        if message.is_empty() {
            return Err(LedgerError::ParseError(
                "Messaggio heartbeat vuoto".to_string(),
            ));
        }
        let output = Command::new(&self.cast_bin)
            .args(["wallet", "sign", "--private-key", pk, message])
            .output()
            .map_err(|e| LedgerError::CommandFailed(format!("Impossibile avviare cast: {e}")))?;
        if !output.status.success() {
            return Err(LedgerError::CommandFailed(
                "cast wallet sign fallito (verifica chiave privata o installazione cast)"
                    .to_string(),
            ));
        }
        let sig = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !sig.starts_with("0x") || sig.len() < 130 {
            return Err(LedgerError::ParseError(
                "Firma EIP-191 restituita da cast non valida".to_string(),
            ));
        }
        Ok(sig)
    }

    /// Verifica crittograficamente una firma EIP-191 tramite `cast wallet verify`.
    pub fn verify_heartbeat_signature(
        &self,
        expected_addr: &str,
        message: &str,
        signature: &str,
    ) -> Result<bool, LedgerError> {
        let addr = expected_addr.trim();
        let sig = signature.trim();
        if addr.is_empty() || message.is_empty() || sig.is_empty() {
            return Ok(false);
        }
        let output = Command::new(&self.cast_bin)
            .args(["wallet", "verify", "--address", addr, message, sig])
            .output()
            .map_err(|e| LedgerError::CommandFailed(format!("Impossibile avviare cast: {e}")))?;
        Ok(output.status.success())
    }

    /// Il Cliente approva e sottoscrive il piano di abbonamento (es. Starter 10 USDt/mese).
    pub fn subscribe_plan(
        &self,
        client_pk: &str,
        plan_id: u64,
        price_micro_usdt: MicroUsdt,
    ) -> Result<String, LedgerError> {
        let price_str = price_micro_usdt.to_string();
        self.cast_send(
            client_pk,
            &self.usdt_address,
            "approve(address,uint256)",
            &[&self.escrow_address, &price_str],
        )?;
        let plan_str = plan_id.to_string();
        self.cast_send(client_pk, &self.escrow_address, "subscribe(uint256)", &[&plan_str])
    }

    /// L'Operatore del Trust Network apre un Cottimo di Servizio finanziato dal `subscriptionPool`.
    pub fn dispatch_subscription_task(
        &self,
        operator_pk: &str,
        network_id: u64,
        spec_hash: &str,
        reward_micro_usdt: MicroUsdt,
        lease_secs: u64,
    ) -> Result<(u64, String), LedgerError> {
        let task_id = self.next_task_id()?;
        let net_str = network_id.to_string();
        let reward_str = reward_micro_usdt.to_string();
        let lease_str = lease_secs.to_string();
        let tx = self.cast_send(
            operator_pk,
            &self.escrow_address,
            "dispatchSubscriptionTask(uint256,bytes32,uint256,uint64)",
            &[&net_str, spec_hash, &reward_str, &lease_str],
        )?;
        Ok((task_id, tx))
    }

    /// Il Worker prende formalmente in carico il cottimo (`claimTask`).
    pub fn claim_task(&self, worker_pk: &str, task_id: u64) -> Result<String, LedgerError> {
        let id_str = task_id.to_string();
        self.cast_send(worker_pk, &self.escrow_address, "claimTask(uint256)", &[&id_str])
    }

    /// Il Worker consegna l'hash crittografico della sessione QVAC completata (`submitResult`).
    pub fn submit_result(
        &self,
        worker_pk: &str,
        task_id: u64,
        result_hash: &str,
    ) -> Result<String, LedgerError> {
        let id_str = task_id.to_string();
        self.cast_send(
            worker_pk,
            &self.escrow_address,
            "submitResult(uint256,bytes32)",
            &[&id_str, result_hash],
        )
    }

    /// Il Trust Network Operator verifica il lavoro e scatena il payout atomico 80/9/8/3%.
    pub fn verify_and_settle(&self, operator_pk: &str, task_id: u64) -> Result<String, LedgerError> {
        let id_str = task_id.to_string();
        self.cast_send(
            operator_pk,
            &self.escrow_address,
            "verifyAndSettle(uint256)",
            &[&id_str],
        )
    }

    pub fn claim_operator_rewards(
        &self,
        operator_pk: &str,
        network_id: u64,
    ) -> Result<String, LedgerError> {
        let net_str = network_id.to_string();
        self.cast_send(
            operator_pk,
            &self.escrow_address,
            "claimOperatorRewards(uint256)",
            &[&net_str],
        )
    }

    pub fn claim_staker_rewards(
        &self,
        staker_pk: &str,
        network_id: u64,
    ) -> Result<String, LedgerError> {
        let net_str = network_id.to_string();
        self.cast_send(
            staker_pk,
            &self.escrow_address,
            "claimStakerRewards(uint256)",
            &[&net_str],
        )
    }

    pub fn withdraw_protocol_fees(&self, gov_pk: &str) -> Result<String, LedgerError> {
        self.cast_send(gov_pk, &self.escrow_address, "withdrawProtocolFees()", &[])
    }

    fn cast_call(&self, target: &str, sig: &str, args: &[&str]) -> Result<String, LedgerError> {
        let mut cmd = Command::new(&self.cast_bin);
        cmd.args(["call", "--rpc-url", &self.rpc_url, target, sig]);
        cmd.args(args);

        let output = cmd
            .output()
            .map_err(|e| LedgerError::CommandFailed(e.to_string()))?;
        if !output.status.success() {
            return Err(LedgerError::CommandFailed(
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    fn cast_send(
        &self,
        private_key: &str,
        target: &str,
        sig: &str,
        args: &[&str],
    ) -> Result<String, LedgerError> {
        let mut cmd = Command::new(&self.cast_bin);
        cmd.args([
            "send",
            "--rpc-url",
            &self.rpc_url,
            "--private-key",
            private_key,
            target,
            sig,
        ]);
        cmd.args(args);

        let output = cmd
            .output()
            .map_err(|e| LedgerError::CommandFailed(e.to_string()))?;
        if !output.status.success() {
            return Err(LedgerError::CommandFailed(
                String::from_utf8_lossy(&output.stderr).trim().to_string(),
            ));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        // Estrae transactionHash se presente
        for line in stdout.lines() {
            if let Some(rest) = line.strip_prefix("transactionHash") {
                return Ok(rest.trim().to_string());
            }
        }
        Ok(stdout.trim().to_string())
    }
}

/// Parsa l'output di `cast call` che può essere `"8000000 [8e6]"` -> `8_000_000`.
pub fn parse_cast_uint(raw: &str) -> Result<u64, LedgerError> {
    let token = raw
        .split_whitespace()
        .next()
        .ok_or_else(|| LedgerError::ParseError(format!("Valore uint vuoto: '{raw}'")))?;
    token
        .parse::<u64>()
        .map_err(|_| LedgerError::ParseError(format!("Impossibile parsare uint: '{token}'")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cast_formatted_uint_with_scientific_suffix() {
        assert_eq!(parse_cast_uint("8000000 [8e6]").unwrap(), 8_000_000);
        assert_eq!(parse_cast_uint("640000 [6.4e5]").unwrap(), 640_000);
        assert_eq!(parse_cast_uint("0").unwrap(), 0);
    }

    #[test]
    fn derives_deterministic_bip39_addresses_matching_tether_wdk() {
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

        let ledger = CastLedger::new(cast_bin, "http://127.0.0.1:8545", "0x0", "0x0");
        // Mnemonica pubblica di test standard (BIP-39 / BIP-44 m/44'/60'/0'/0/{index})
        let test_mnemonic = "test test test test test test test test test test test junk";
        let expected = [
            (0u32, LocalDevAccounts::GOV_ADDR),
            (1u32, LocalDevAccounts::OPERATOR_ADDR),
            (2u32, LocalDevAccounts::STAKER_ADDR),
            (3u32, LocalDevAccounts::WORKER_ADDR),
            (4u32, LocalDevAccounts::CLIENT_ADDR),
        ];

        for (index, expected_addr) in expected {
            let derived = ledger.derive_wdk_address(test_mnemonic, index).unwrap();
            assert_eq!(
                derived.to_lowercase(),
                expected_addr.to_lowercase(),
                "Mismatch BIP-39/WDK sull'indice {index}"
            );
        }
    }

    #[test]
    fn signs_and_verifies_eip191_heartbeat_payload_and_rejects_tampering() {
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

        let ledger = CastLedger::new(cast_bin, "http://127.0.0.1:8545", "0x0", "0x0");
        let hb = magma_core::p2p::SignedHeartbeat {
            worker: LocalDevAccounts::WORKER_ADDR.to_string(),
            endpoint: "http://127.0.0.1:7800".to_string(),
            gpu: "NVIDIA GeForce RTX 3070 Laptop GPU".to_string(),
            vram_total_mib: 8192,
            vram_free_mib: 7486,
            temp_c: 61,
            ac_power: true,
            tok_per_sec: 50.0,
            eligible_models: vec![
                "QWEN3_600M_INST_Q4".to_string(),
                "QWEN3_8B_INST_Q4_K_M".to_string(),
            ],
            hardware_fingerprint: "hwfp-dev-rtx3070".to_string(),
            timestamp_secs: 1_700_000_123,
            nonce: 1,
            transport: magma_core::p2p::TransportKind::DirectHttp,
            signature: String::new(),
        };

        let canonical = hb.canonical_message();
        let signature = ledger
            .sign_heartbeat_payload(LocalDevAccounts::WORKER_PK, &canonical)
            .unwrap();
        assert!(signature.starts_with("0x"));

        // Verifica valida con stesso messaggio e indirizzo Worker atteso
        assert!(ledger
            .verify_heartbeat_signature(LocalDevAccounts::WORKER_ADDR, &canonical, &signature)
            .unwrap());

        // Messaggio manomesso (es. temperatura o tok/s alterati) -> rifiutato
        let tampered = canonical.replace("|50|", "|500|");
        assert!(!ledger
            .verify_heartbeat_signature(LocalDevAccounts::WORKER_ADDR, &tampered, &signature)
            .unwrap());

        // Indirizzo wallet diverso -> rifiutato
        assert!(!ledger
            .verify_heartbeat_signature(LocalDevAccounts::CLIENT_ADDR, &canonical, &signature)
            .unwrap());
    }
}
