//! Modulo Freemium Pool & Anti-Self-Farming (`KZ-021b` / `v0.9.0-freemium-pool`) in puro Rust `std`.
//!
//! Zero dipendenze Cargo esterne:
//! - SHA-256 (FIPS 180-4) & HMAC-SHA256 (RFC 2104) in puro `std`;
//! - `derive_ip_subnet` (IPv4 `/24`, IPv6 `/48`, loopback);
//! - `FairUseRateLimiter` (20 req/ora per sessione/IP, burst subnet `/24` 60/ora, cap 512 token, max 4000 char, blocco Class L/XL);
//! - `select_free_tier_worker`: anti-steering (`preferred_worker` vietato), anti-self-farming (subnet + fingerprint),
//!   selezione Rendezvous HMAC-SHA256 non-pilotabile;
//! - Cookie/Token anonimo zero-PII `magma_free_ref` (TTL 7 giorni, firmato HMAC-SHA256) e `FreeTierAttributionLedger`
//!   con anti-self-referral, deduplica 90 giorni, cap `<= 5%` del Pass, split `70%` Free CU + `30%` Conversion Points
//!   e `epoch_proof_root` SHA-256 deterministico.

use std::collections::{BTreeMap, HashMap};
use std::fmt;

use crate::models::ModelClass;
pub use crate::p2p::derive_ip_subnet;
use crate::p2p::{PeerRecord, PeerRegistry};

/// Limite fair-use predefinito per singola sessione/dispositivo (richieste / ora).
pub const DEFAULT_FREE_REQ_PER_HOUR: u32 = 20;

/// Limite burst condiviso su intera subnet `/24` o `/48` (richieste / ora).
pub const DEFAULT_SUBNET_BURST_PER_HOUR: u32 = 60;

/// Finestra sliding del rate limiter (1 ora).
pub const DEFAULT_FREE_WINDOW_SECS: u64 = 3_600;

/// Cap massimo di token generabili per singolo turno sul free tier.
pub const DEFAULT_FREE_MAX_TOKENS_CAP: u32 = 512;

/// Lunghezza massima del prompt utente sul free tier (caratteri).
pub const DEFAULT_FREE_MAX_PROMPT_CHARS: usize = 4_000;

/// TTL massimo del token anonimo di attribuzione `magma_free_ref` (7 giorni).
pub const FREE_REF_TTL_SECS: u64 = 604_800;

/// Finestra di deduplica conversioni per wallet (90 giorni).
pub const CONVERSION_DEDUP_WINDOW_SECS: u64 = 7_776_000;

/// Cap massimo premio conversione rispetto al prezzo del Pass (5% = 500 bps).
pub const MAX_CONVERSION_REWARD_BPS: u64 = 500;

/// Peso pool Free CU (70%).
pub const FREE_CU_POOL_SHARE_BPS: u64 = 7_000;

/// Peso pool Conversion Points (30%).
pub const CONVERSION_POOL_SHARE_BPS: u64 = 3_000;

// ============================================================================
// Pure-std SHA-256 (FIPS 180-4) & HMAC-SHA256 (RFC 2104)
// ============================================================================

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const SHA256_H0: [u32; 8] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

/// Calcola il digest SHA-256 (FIPS 180-4) in puro Rust `std`.
pub fn sha256(data: &[u8]) -> [u8; 32] {
    let mut state = SHA256_H0;
    let bit_len = (data.len() as u64).wrapping_mul(8);

    let mut padded = Vec::with_capacity(((data.len() + 9 + 63) / 64) * 64);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for block in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, chunk) in block.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    let mut out = [0u8; 32];
    for (i, word) in state.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

/// Calcola HMAC-SHA256 (RFC 2104) in puro Rust `std`.
pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha256(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Vec::with_capacity(64 + data.len());
    inner.extend_from_slice(&ipad);
    inner.extend_from_slice(data);
    let inner_hash = sha256(&inner);

    let mut outer = Vec::with_capacity(64 + 32);
    outer.extend_from_slice(&opad);
    outer.extend_from_slice(&inner_hash);
    sha256(&outer)
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn hex_decode(hex: &str) -> Result<Vec<u8>, String> {
    let bytes = hex.as_bytes();
    if bytes.len() % 2 != 0 {
        return Err("Invalid hex length".to_string());
    }
    let mut out = Vec::with_capacity(bytes.len() / 2);
    let nibble = |c: u8| -> Result<u8, String> {
        match c {
            b'0'..=b'9' => Ok(c - b'0'),
            b'a'..=b'f' => Ok(c - b'a' + 10),
            b'A'..=b'F' => Ok(c - b'A' + 10),
            _ => Err("Invalid hex character".to_string()),
        }
    };
    for pair in bytes.chunks_exact(2) {
        out.push((nibble(pair[0])? << 4) | nibble(pair[1])?);
    }
    Ok(out)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

// ============================================================================
// Fair-Use Rate Limiter (Class S/M only, 20 req/h, subnet burst 60/h, 512 tok)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FreeQuotaLease {
    pub remaining_turns: u32,
    pub effective_max_tokens: u32,
    pub reset_at_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FreeGateError {
    UpgradeRequired {
        requested_class: ModelClass,
    },
    RateLimitExceeded {
        retry_after_secs: u64,
    },
    PromptTooLong {
        max_chars: usize,
        actual_chars: usize,
    },
}

impl fmt::Display for FreeGateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            FreeGateError::UpgradeRequired { requested_class } => write!(
                f,
                "Modello {:?} riservato ai piani Starter/Pro (upgrade richiesto)",
                requested_class
            ),
            FreeGateError::RateLimitExceeded { retry_after_secs } => write!(
                f,
                "Quota free tier esaurita: riprova tra {retry_after_secs}s o attiva il Pass Starter"
            ),
            FreeGateError::PromptTooLong {
                max_chars,
                actual_chars,
            } => write!(
                f,
                "Prompt troppo lungo per il free tier ({actual_chars} > {max_chars} caratteri)"
            ),
        }
    }
}

impl std::error::Error for FreeGateError {}

/// Rate limiter sliding-window a doppio contatore (`ip_subnet` + `device_session`).
#[derive(Debug, Clone)]
pub struct FairUseRateLimiter {
    pub per_device_limit: u32,
    pub subnet_burst_limit: u32,
    pub window_secs: u64,
    pub max_tokens_cap: u32,
    pub max_prompt_chars: usize,
    device_windows: HashMap<String, Vec<u64>>,
    subnet_windows: HashMap<String, Vec<u64>>,
}

impl Default for FairUseRateLimiter {
    fn default() -> Self {
        Self::new()
    }
}

impl FairUseRateLimiter {
    pub fn new() -> Self {
        Self {
            per_device_limit: DEFAULT_FREE_REQ_PER_HOUR,
            subnet_burst_limit: DEFAULT_SUBNET_BURST_PER_HOUR,
            window_secs: DEFAULT_FREE_WINDOW_SECS,
            max_tokens_cap: DEFAULT_FREE_MAX_TOKENS_CAP,
            max_prompt_chars: DEFAULT_FREE_MAX_PROMPT_CHARS,
            device_windows: HashMap::new(),
            subnet_windows: HashMap::new(),
        }
    }

    pub fn check_and_consume(
        &mut self,
        ip_subnet: &str,
        device_session: &str,
        model_class: ModelClass,
        requested_max_tokens: u32,
        prompt_len: usize,
        now_secs: u64,
    ) -> Result<FreeQuotaLease, FreeGateError> {
        if model_class > ModelClass::LaptopGpu {
            return Err(FreeGateError::UpgradeRequired {
                requested_class: model_class,
            });
        }
        if prompt_len > self.max_prompt_chars {
            return Err(FreeGateError::PromptTooLong {
                max_chars: self.max_prompt_chars,
                actual_chars: prompt_len,
            });
        }

        let subnet_key = {
            let s = ip_subnet.trim().to_ascii_lowercase();
            if s.is_empty() {
                "unknown".to_string()
            } else {
                s
            }
        };
        let device_key = {
            let d = device_session.trim();
            if d.is_empty() {
                format!("ip:{subnet_key}")
            } else {
                format!("dev:{d}")
            }
        };

        let window = self.window_secs;
        {
            let dev_hits = self.device_windows.entry(device_key.clone()).or_default();
            dev_hits.retain(|&ts| now_secs.saturating_sub(ts) < window);
            if dev_hits.len() >= self.per_device_limit as usize {
                let oldest = dev_hits.first().copied().unwrap_or(now_secs);
                let retry_after_secs = oldest
                    .saturating_add(window)
                    .saturating_sub(now_secs)
                    .max(1);
                return Err(FreeGateError::RateLimitExceeded { retry_after_secs });
            }
        }
        {
            let sub_hits = self.subnet_windows.entry(subnet_key.clone()).or_default();
            sub_hits.retain(|&ts| now_secs.saturating_sub(ts) < window);
            if sub_hits.len() >= self.subnet_burst_limit as usize {
                let oldest = sub_hits.first().copied().unwrap_or(now_secs);
                let retry_after_secs = oldest
                    .saturating_add(window)
                    .saturating_sub(now_secs)
                    .max(1);
                return Err(FreeGateError::RateLimitExceeded { retry_after_secs });
            }
        }

        let dev_hits = self.device_windows.entry(device_key).or_default();
        dev_hits.push(now_secs);
        let dev_oldest = dev_hits.first().copied().unwrap_or(now_secs);
        let dev_rem = self.per_device_limit.saturating_sub(dev_hits.len() as u32);

        let sub_hits = self.subnet_windows.entry(subnet_key).or_default();
        sub_hits.push(now_secs);
        let sub_rem = self
            .subnet_burst_limit
            .saturating_sub(sub_hits.len() as u32);

        let effective_max_tokens = if requested_max_tokens == 0 {
            self.max_tokens_cap
        } else {
            requested_max_tokens.min(self.max_tokens_cap)
        };

        Ok(FreeQuotaLease {
            remaining_turns: dev_rem.min(sub_rem),
            effective_max_tokens,
            reset_at_secs: dev_oldest.saturating_add(window),
        })
    }
}

// ============================================================================
// Anti-Self-Farming Free-Tier Worker Selection (Rendezvous HMAC-SHA256)
// ============================================================================

/// Seleziona un Worker per il free tier in modo crittograficamente non-pilotabile lato client,
/// bloccando steering (`preferred_worker`), modelli `Class L/XL`, stessa subnet e stesso fingerprint.
#[allow(clippy::too_many_arguments)]
pub fn select_free_tier_worker(
    registry: &PeerRegistry,
    model_id: &str,
    model_class: ModelClass,
    preferred_worker: Option<&str>,
    client_subnet: &str,
    client_fingerprint: Option<&str>,
    allow_localhost_self_route: bool,
    server_secret: &[u8],
    server_nonce: u64,
    max_temp_c: u8,
    now_secs: u64,
    ttl_secs: u64,
) -> Result<PeerRecord, String> {
    if preferred_worker.is_some() {
        return Err("preferred_worker steering is forbidden on free tier".to_string());
    }
    if model_class > ModelClass::LaptopGpu {
        return Err(
            "Free tier supports only Class S and Class M models (upgrade required)".to_string(),
        );
    }

    let client_sub = client_subnet.trim().to_ascii_lowercase();
    let client_fp = client_fingerprint
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());

    let candidates: Vec<&PeerRecord> = registry
        .peers()
        .into_iter()
        .filter(|p| p.quarantine.is_healthy())
        .filter(|p| now_secs.saturating_sub(p.last_seen_secs) <= ttl_secs)
        .filter(|p| p.ac_power && p.temp_c <= max_temp_c)
        .filter(|p| p.has_free_slot())
        .filter(|p| p.eligible_models.iter().any(|m| m == model_id))
        .filter(|p| {
            let peer_sub = p.peer_subnet.trim().to_ascii_lowercase();
            if peer_sub.is_empty() || client_sub.is_empty() {
                return true;
            }
            if peer_sub == client_sub {
                allow_localhost_self_route && client_sub == "loopback"
            } else {
                true
            }
        })
        .filter(|p| match client_fp {
            Some(cfp) => p.hardware_fingerprint.is_empty() || p.hardware_fingerprint != cfp,
            None => true,
        })
        .collect();

    if candidates.is_empty() {
        return Err("No eligible free-tier worker available".to_string());
    }

    // Selezione non-pilotabile: Weighted Rendezvous Hashing (Efraimidis-Spirakis) su HMAC-SHA256
    let epoch_min = now_secs / 60;
    let mut best_peer: Option<&PeerRecord> = None;
    let mut best_score = f64::NEG_INFINITY;

    for peer in candidates {
        let msg = format!("{server_nonce}|{epoch_min}|{}", peer.worker.to_lowercase());
        let digest = hmac_sha256(server_secret, msg.as_bytes());
        let h_u64 = u64::from_be_bytes([
            digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7],
        ]);
        // Uniforme strettamente in (0, 1)
        let u = ((h_u64 as f64) + 0.5) / ((u64::MAX as f64) + 1.0);
        let weight = peer.effective_routing_weight(model_id).max(0.01);
        let score = u.powf(1.0 / weight);

        let is_better = match best_peer {
            None => true,
            Some(curr) => {
                score > best_score
                    || (score == best_score
                        && peer.worker.to_lowercase() < curr.worker.to_lowercase())
            }
        };
        if is_better {
            best_score = score;
            best_peer = Some(peer);
        }
    }

    best_peer
        .cloned()
        .ok_or_else(|| "No eligible free-tier worker available".to_string())
}

// ============================================================================
// Zero-PII Attribution Token (`magma_free_ref`) & FreeTierAttributionLedger
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FreeRefTouch {
    pub worker: String,
    pub cu: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FreeRefPayload {
    pub sid: String,
    pub iat: u64,
    pub exp: u64,
    pub touches: Vec<FreeRefTouch>,
}

/// Firma un payload anonimo zero-PII nel formato `v1.<hex_payload>.<hmac_hex>`.
pub fn sign_free_ref_token(secret: &[u8], payload: &FreeRefPayload) -> String {
    let touches_csv = payload
        .touches
        .iter()
        .map(|t| format!("{}:{}", t.worker.trim().to_lowercase(), t.cu))
        .collect::<Vec<_>>()
        .join(",");
    let raw = format!(
        "{}|{}|{}|{}",
        payload.sid.trim(),
        payload.iat,
        payload.exp,
        touches_csv
    );
    let payload_hex = hex_encode(raw.as_bytes());
    let signing_input = format!("v1.{payload_hex}");
    let mac = hex_encode(&hmac_sha256(secret, signing_input.as_bytes()));
    format!("{signing_input}.{mac}")
}

/// Verifica firma HMAC-SHA256 (constant-time) e scadenza (TTL <= 7 giorni) di `magma_free_ref`.
pub fn verify_free_ref_token(
    secret: &[u8],
    token: &str,
    now_secs: u64,
) -> Result<FreeRefPayload, String> {
    let parts: Vec<&str> = token.trim().split('.').collect();
    if parts.len() != 3 || parts[0] != "v1" {
        return Err("Malformed free_ref token".to_string());
    }
    let payload_hex = parts[1];
    let provided_mac = parts[2];

    let signing_input = format!("v1.{payload_hex}");
    let expected_mac = hex_encode(&hmac_sha256(secret, signing_input.as_bytes()));
    if !constant_time_eq(expected_mac.as_bytes(), provided_mac.as_bytes()) {
        return Err("Invalid free_ref HMAC signature".to_string());
    }

    let decoded = hex_decode(payload_hex)?;
    let raw = String::from_utf8(decoded).map_err(|_| "Invalid UTF-8 in free_ref".to_string())?;
    let fields: Vec<&str> = raw.split('|').collect();
    if fields.len() != 4 {
        return Err("Malformed free_ref payload fields".to_string());
    }

    let sid = fields[0].to_string();
    if sid.is_empty() {
        return Err("Empty session id in free_ref".to_string());
    }
    let iat = fields[1]
        .parse::<u64>()
        .map_err(|_| "Invalid iat in free_ref".to_string())?;
    let exp = fields[2]
        .parse::<u64>()
        .map_err(|_| "Invalid exp in free_ref".to_string())?;

    if exp < iat || exp.saturating_sub(iat) > FREE_REF_TTL_SECS {
        return Err("Invalid TTL in free_ref token".to_string());
    }
    if now_secs > exp {
        return Err("Expired free_ref token".to_string());
    }

    let mut touches = Vec::new();
    if !fields[3].is_empty() {
        for item in fields[3].split(',') {
            let (w, cu_str) = item
                .split_once(':')
                .ok_or_else(|| "Malformed touch entry in free_ref".to_string())?;
            let cu = cu_str
                .parse::<u64>()
                .map_err(|_| "Invalid touch CU in free_ref".to_string())?;
            if !w.is_empty() && cu > 0 {
                touches.push(FreeRefTouch {
                    worker: w.to_string(),
                    cu,
                });
            }
        }
    }

    Ok(FreeRefPayload {
        sid,
        iat,
        exp,
        touches,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConversionAttributionResult {
    pub awarded_points_by_worker: BTreeMap<String, u64>,
    pub total_awarded_points: u64,
    pub capped_reward_micro_usdt: u64,
    pub blocked_touches: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WorkerEpochShare {
    pub worker: String,
    pub free_cu: u64,
    pub conversion_points: u64,
    pub combined_weight: f64,
    pub weight_bps: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EpochPayoutDistribution {
    pub epoch_id: u64,
    pub shares: Vec<WorkerEpochShare>,
    pub epoch_proof_root: String,
}

/// Ledger di attribuzione Free-Tier Pool con anti-self-referral, deduplica 90 giorni,
/// cap conversione `<= 5%` del Pass e split `70%` Free CU + `30%` Conversion Points.
#[derive(Debug, Default, Clone)]
pub struct FreeTierAttributionLedger {
    pub free_cu_by_worker: HashMap<String, u64>,
    pub conversion_points_by_worker: HashMap<String, u64>,
    pub wallet_last_converted_at: HashMap<String, u64>,
    pub worker_subnets: HashMap<String, String>,
}

impl FreeTierAttributionLedger {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record_free_cu(&mut self, worker: &str, worker_subnet: &str, cu: u64) {
        let key = worker.trim().to_lowercase();
        if key.is_empty() {
            return;
        }
        *self.free_cu_by_worker.entry(key.clone()).or_insert(0) += cu;
        let sub = worker_subnet.trim().to_ascii_lowercase();
        if !sub.is_empty() {
            self.worker_subnets.insert(key, sub);
        }
    }

    pub fn record_conversion(
        &mut self,
        subscriber_wallet: &str,
        subscriber_subnet: &str,
        pass_price_micro_usdt: u64,
        payload: &FreeRefPayload,
        now_secs: u64,
    ) -> Result<ConversionAttributionResult, String> {
        let sub_key = subscriber_wallet.trim().to_lowercase();
        if sub_key.is_empty() {
            return Err("Missing subscriber wallet".to_string());
        }

        if let Some(&last_at) = self.wallet_last_converted_at.get(&sub_key) {
            if now_secs.saturating_sub(last_at) < CONVERSION_DEDUP_WINDOW_SECS {
                return Err("Duplicate conversion within 90-day deduplication window".to_string());
            }
        }

        let sub_net = subscriber_subnet.trim().to_ascii_lowercase();
        let mut valid_cu_by_worker: BTreeMap<String, u64> = BTreeMap::new();
        let mut blocked_touches = 0usize;

        for touch in &payload.touches {
            let w_key = touch.worker.trim().to_lowercase();
            if w_key.is_empty() || touch.cu == 0 {
                continue;
            }
            let same_wallet = w_key == sub_key;
            let same_subnet = !sub_net.is_empty()
                && sub_net != "unknown"
                && self
                    .worker_subnets
                    .get(&w_key)
                    .map(|ws| ws == &sub_net)
                    .unwrap_or(false);

            if same_wallet || same_subnet {
                blocked_touches += 1;
                continue;
            }
            *valid_cu_by_worker.entry(w_key).or_insert(0) += touch.cu;
        }

        let total_valid_cu: u64 = valid_cu_by_worker.values().sum();
        if total_valid_cu == 0 {
            return Err("Self-referral blocked: no eligible third-party worker touches".to_string());
        }

        // Cap rigoroso <= 5% del prezzo del Pass (500 bps)
        let capped_reward_micro_usdt =
            ((pass_price_micro_usdt as u128 * MAX_CONVERSION_REWARD_BPS as u128) / 10_000) as u64;

        let mut awarded_points_by_worker: BTreeMap<String, u64> = BTreeMap::new();
        let mut total_awarded_points = 0u64;
        for (w_key, cu) in valid_cu_by_worker {
            let share =
                ((capped_reward_micro_usdt as u128 * cu as u128) / total_valid_cu as u128) as u64;
            if share > 0 {
                *self
                    .conversion_points_by_worker
                    .entry(w_key.clone())
                    .or_insert(0) += share;
                awarded_points_by_worker.insert(w_key, share);
                total_awarded_points = total_awarded_points.saturating_add(share);
            }
        }

        self.wallet_last_converted_at.insert(sub_key, now_secs);

        Ok(ConversionAttributionResult {
            awarded_points_by_worker,
            total_awarded_points,
            capped_reward_micro_usdt,
            blocked_touches,
        })
    }

    /// Calcola i pesi di payout di epoca con split `70%` Free CU + `30%` Conversion Points
    /// e genera `epoch_proof_root` deterministico SHA-256.
    pub fn compute_epoch_payout_weights(&self, epoch_id: u64) -> EpochPayoutDistribution {
        let mut all_workers: BTreeMap<String, (u64, u64)> = BTreeMap::new();
        for (w, &cu) in &self.free_cu_by_worker {
            all_workers.entry(w.clone()).or_insert((0, 0)).0 += cu;
        }
        for (w, &pts) in &self.conversion_points_by_worker {
            all_workers.entry(w.clone()).or_insert((0, 0)).1 += pts;
        }

        let total_cu: u64 = all_workers.values().map(|(cu, _)| *cu).sum();
        let total_pts: u64 = all_workers.values().map(|(_, pts)| *pts).sum();

        let (cu_alpha, pts_alpha) = match (total_cu > 0, total_pts > 0) {
            (true, true) => (
                FREE_CU_POOL_SHARE_BPS as f64 / 10_000.0,
                CONVERSION_POOL_SHARE_BPS as f64 / 10_000.0,
            ),
            (true, false) => (1.0, 0.0),
            (false, true) => (0.0, 1.0),
            (false, false) => (0.0, 0.0),
        };

        let mut shares = Vec::with_capacity(all_workers.len());
        let mut canonical_parts = Vec::with_capacity(all_workers.len());

        for (worker, (free_cu, conversion_points)) in all_workers {
            let cu_part = if total_cu > 0 {
                (free_cu as f64 / total_cu as f64) * cu_alpha
            } else {
                0.0
            };
            let pts_part = if total_pts > 0 {
                (conversion_points as f64 / total_pts as f64) * pts_alpha
            } else {
                0.0
            };
            let combined_weight = cu_part + pts_part;
            let weight_bps = (combined_weight * 10_000.0).round() as u64;
            canonical_parts.push(format!(
                "{worker}:{free_cu}:{conversion_points}:{weight_bps}"
            ));
            shares.push(WorkerEpochShare {
                worker,
                free_cu,
                conversion_points,
                combined_weight,
                weight_bps,
            });
        }

        let canonical = format!(
            "magma-free-epoch:v1|{epoch_id}|{}",
            canonical_parts.join(";")
        );
        let epoch_proof_root = format!("0x{}", hex_encode(&sha256(canonical.as_bytes())));

        EpochPayoutDistribution {
            epoch_id,
            shares,
            epoch_proof_root,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::p2p::{SignedHeartbeat, TransportKind};

    fn make_hb(
        worker: &str,
        endpoint: &str,
        tok_per_sec: f32,
        models: Vec<&str>,
        fp: &str,
        now: u64,
    ) -> SignedHeartbeat {
        SignedHeartbeat {
            worker: worker.to_string(),
            endpoint: endpoint.to_string(),
            gpu: "RTX 3070".to_string(),
            vram_total_mib: 8192,
            vram_free_mib: 7400,
            temp_c: 58,
            ac_power: true,
            tok_per_sec,
            eligible_models: models.into_iter().map(String::from).collect(),
            hardware_fingerprint: fp.to_string(),
            timestamp_secs: now,
            nonce: 1,
            transport: TransportKind::DirectHttp,
            signature: "0xsig".to_string(),
        }
    }

    #[test]
    fn free_worker_selection_excludes_class_l_xl_and_same_subnet() {
        assert_eq!(derive_ip_subnet("192.168.1.42"), "192.168.1.0/24");
        assert_eq!(derive_ip_subnet("127.0.0.1"), "loopback");
        assert_eq!(derive_ip_subnet("::1"), "loopback");
        assert_eq!(derive_ip_subnet("2001:db8:abcd::42"), "2001:db8:abcd::/48");

        let mut reg = PeerRegistry::new();
        let now = 50_000;
        let secret = b"magma-test-free-secret-v1";

        // Worker sulla stessa subnet del client (192.168.1.10 -> 192.168.1.0/24)
        reg.register_heartbeat(
            make_hb(
                "0xSameSubnetWorker",
                "http://192.168.1.10:7800",
                80.0,
                vec!["QWEN3_8B_INST_Q4_K_M", "GEMMA4_31B_MULTIMODAL_Q4_K_M"],
                "hwfp-same-sub",
                now,
            ),
            true,
            true,
            now,
        )
        .unwrap();
        reg.set_worker_network("0xSameSubnetWorker", "192.168.1.10");

        // Worker remoto su subnet diversa (203.0.113.20 -> 203.0.113.0/24)
        reg.register_heartbeat(
            make_hb(
                "0xRemoteWorker",
                "http://203.0.113.20:7800",
                50.0,
                vec!["QWEN3_8B_INST_Q4_K_M", "GEMMA4_31B_MULTIMODAL_Q4_K_M"],
                "hwfp-remote",
                now,
            ),
            true,
            true,
            now,
        )
        .unwrap();
        reg.set_worker_network("0xRemoteWorker", "203.0.113.20");

        let client_subnet = derive_ip_subnet("192.168.1.99");

        // 1. Modelli Class L (Workstation) e Class XL (ClusterSharded) bloccati rigidamente
        assert!(select_free_tier_worker(
            &reg,
            "GEMMA4_31B_MULTIMODAL_Q4_K_M",
            ModelClass::Workstation,
            None,
            &client_subnet,
            None,
            false,
            secret,
            1,
            78,
            now + 5,
            180,
        )
        .is_err());
        assert!(select_free_tier_worker(
            &reg,
            "DEEPSEEK_V4_304B_INST_UD_IQ2_M_SHARD",
            ModelClass::ClusterSharded,
            None,
            &client_subnet,
            None,
            false,
            secret,
            1,
            78,
            now + 5,
            180,
        )
        .is_err());

        // 2. Class M consentito ma esclude 0xSameSubnetWorker (stessa /24 del client)
        for nonce in 1..=20 {
            let picked = select_free_tier_worker(
                &reg,
                "QWEN3_8B_INST_Q4_K_M",
                ModelClass::LaptopGpu,
                None,
                &client_subnet,
                None,
                false,
                secret,
                nonce,
                78,
                now + 5,
                180,
            )
            .unwrap();
            assert_eq!(picked.worker, "0xRemoteWorker");
        }

        // 3. Stesso fingerprint del client -> escluso anche se subnet diversa
        let blocked_fp = select_free_tier_worker(
            &reg,
            "QWEN3_8B_INST_Q4_K_M",
            ModelClass::LaptopGpu,
            None,
            &client_subnet,
            Some("hwfp-remote"),
            false,
            secret,
            99,
            78,
            now + 5,
            180,
        );
        assert!(blocked_fp.is_err());
    }

    #[test]
    fn free_worker_selection_rejects_preferred_worker_steering() {
        let mut reg = PeerRegistry::new();
        let now = 51_000;
        reg.register_heartbeat(
            make_hb(
                "0xTargetWorker",
                "http://198.51.100.5:7800",
                60.0,
                vec!["QWEN3_600M_INST_Q4"],
                "hwfp-target",
                now,
            ),
            true,
            true,
            now,
        )
        .unwrap();
        reg.set_worker_network("0xTargetWorker", "198.51.100.5");

        let err = select_free_tier_worker(
            &reg,
            "QWEN3_600M_INST_Q4",
            ModelClass::EdgeFast,
            Some("0xTargetWorker"),
            "203.0.113.0/24",
            None,
            false,
            b"secret-key",
            1,
            78,
            now + 2,
            180,
        )
        .unwrap_err();
        assert_eq!(err, "preferred_worker steering is forbidden on free tier");
    }

    #[test]
    fn free_worker_selection_is_non_steerable_and_balanced_across_peers() {
        let mut reg = PeerRegistry::new();
        let now = 52_000;
        let workers = ["0xFreePeer1", "0xFreePeer2", "0xFreePeer3", "0xFreePeer4"];

        for (i, w) in workers.iter().enumerate() {
            reg.register_heartbeat(
                make_hb(
                    w,
                    &format!("http://198.51.100.{}:7800", i + 10),
                    50.0,
                    vec!["QWEN3_600M_INST_Q4"],
                    &format!("hwfp-free-{i}"),
                    now,
                ),
                true,
                true,
                now,
            )
            .unwrap();
            reg.set_worker_network(w, format!("198.51.{}.10", i + 10));
        }

        let mut counts: HashMap<String, usize> = HashMap::new();
        for nonce in 0..400u64 {
            let picked = select_free_tier_worker(
                &reg,
                "QWEN3_600M_INST_Q4",
                ModelClass::EdgeFast,
                None,
                "203.0.113.0/24",
                None,
                false,
                b"server-ephemeral-secret-kz021b",
                nonce,
                78,
                now + 10,
                180,
            )
            .unwrap();
            *counts.entry(picked.worker).or_insert(0) += 1;
        }

        // Su 400 selezioni con 4 peer identici, atteso ~100 ciascuno (tolleranza statistica ampia [65, 135])
        for w in workers {
            let c = counts.get(w).copied().unwrap_or(0);
            assert!(
                (65..=135).contains(&c),
                "Distribuzione HMAC Rendezvous sbilanciata per {w}: {c} ({counts:?})"
            );
        }
    }

    #[test]
    fn fair_use_rate_limiter_enforces_20_req_per_hour_and_512_token_cap() {
        let mut limiter = FairUseRateLimiter::new();
        let now = 60_000;
        let subnet = "203.0.113.0/24";

        // 1. Class L / XL bloccati con UpgradeRequired
        assert_eq!(
            limiter.check_and_consume(subnet, "sess-1", ModelClass::Workstation, 256, 100, now),
            Err(FreeGateError::UpgradeRequired {
                requested_class: ModelClass::Workstation
            })
        );

        // 2. Prompt oltre 4000 caratteri rifiutato
        assert_eq!(
            limiter.check_and_consume(subnet, "sess-1", ModelClass::EdgeFast, 256, 4001, now),
            Err(FreeGateError::PromptTooLong {
                max_chars: 4000,
                actual_chars: 4001
            })
        );

        // 3. 20 richieste/ora ammesse con cap rigido a 512 token anche se richiesti 4096
        for i in 0..20u32 {
            let lease = limiter
                .check_and_consume(subnet, "sess-1", ModelClass::LaptopGpu, 4096, 200, now + i as u64)
                .unwrap();
            assert_eq!(lease.effective_max_tokens, 512);
            assert_eq!(lease.remaining_turns, 19 - i);
            assert_eq!(lease.reset_at_secs, now + 3_600);
        }

        // 4. La 21esima richiesta nella stessa ora viene bloccata
        let limited = limiter
            .check_and_consume(subnet, "sess-1", ModelClass::LaptopGpu, 128, 100, now + 30)
            .unwrap_err();
        assert!(matches!(
            limited,
            FreeGateError::RateLimitExceeded { retry_after_secs } if retry_after_secs > 0
        ));

        // 5. Altre sessioni sulla stessa subnet /24 possono usare fino al burst cap globale 60/h
        for s_idx in 2..=3 {
            for i in 0..20u32 {
                limiter
                    .check_and_consume(
                        subnet,
                        &format!("sess-{s_idx}"),
                        ModelClass::EdgeFast,
                        256,
                        50,
                        now + 100 + i as u64,
                    )
                    .unwrap();
            }
        }
        // La 61esima sulla stessa subnet (anche con nuova sessione) viene bloccata dal burst cap 60/h
        let subnet_limited = limiter
            .check_and_consume(subnet, "sess-4", ModelClass::EdgeFast, 256, 50, now + 200)
            .unwrap_err();
        assert!(matches!(
            subnet_limited,
            FreeGateError::RateLimitExceeded { .. }
        ));
    }

    #[test]
    fn hmac_attribution_token_verifies_valid_rejects_tampered_and_expired_7d() {
        // Verifica vettori standard FIPS 180-4 SHA-256
        assert_eq!(
            hex_encode(&sha256(b"")),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            hex_encode(&sha256(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let secret = b"magma-cookie-hmac-secret-test";
        let iat = 1_700_000_000;
        let payload = FreeRefPayload {
            sid: "anon-sid-991".to_string(),
            iat,
            exp: iat + FREE_REF_TTL_SECS,
            touches: vec![
                FreeRefTouch {
                    worker: "0xWorkerAlpha".to_string(),
                    cu: 120,
                },
                FreeRefTouch {
                    worker: "0xWorkerBeta".to_string(),
                    cu: 80,
                },
            ],
        };

        let token = sign_free_ref_token(secret, &payload);
        assert!(token.starts_with("v1."));

        // 1. Verifica valida entro i 7 giorni
        let verified = verify_free_ref_token(secret, &token, iat + 3_600).unwrap();
        assert_eq!(verified.sid, "anon-sid-991");
        assert_eq!(verified.touches.len(), 2);
        assert_eq!(verified.touches[0].worker, "0xworkeralpha");
        assert_eq!(verified.touches[0].cu, 120);

        // 2. Manomissione payload o firma -> rifiutata
        let tampered = format!("{token}00");
        assert!(verify_free_ref_token(secret, &tampered, iat + 3_600).is_err());
        assert!(verify_free_ref_token(b"wrong-secret", &token, iat + 3_600).is_err());

        // 3. Token scaduto dopo 7 giorni + 1s -> rifiutato
        let expired = verify_free_ref_token(secret, &token, iat + FREE_REF_TTL_SECS + 1);
        assert_eq!(expired.unwrap_err(), "Expired free_ref token");
    }

    #[test]
    fn anti_self_referral_blocks_same_wallet_same_subnet_and_enforces_90d_dedup() {
        let mut ledger = FreeTierAttributionLedger::new();
        let now = 1_700_100_000;

        ledger.record_free_cu("0xWorkerSelf", "198.51.100.0/24", 1_000);
        ledger.record_free_cu("0xWorkerSameSubnet", "203.0.113.0/24", 1_000);
        ledger.record_free_cu("0xWorkerHonest", "192.0.2.0/24", 1_000);

        // 1. Payload con SOLO self-wallet + stessa subnet del subscriber -> completamente bloccato
        let self_only = FreeRefPayload {
            sid: "sid-self".to_string(),
            iat: now - 100,
            exp: now + 1_000,
            touches: vec![
                FreeRefTouch {
                    worker: "0xWorkerSelf".to_string(),
                    cu: 500,
                },
                FreeRefTouch {
                    worker: "0xWorkerSameSubnet".to_string(),
                    cu: 500,
                },
            ],
        };
        assert!(ledger
            .record_conversion("0xWorkerSelf", "203.0.113.0/24", 10_000_000, &self_only, now)
            .is_err());

        // 2. Payload misto: self-wallet + same-subnet filtrati, solo 0xWorkerHonest premiato col cap 5% (500_000 micro-USDt su Pass 10 USDt)
        let mixed = FreeRefPayload {
            sid: "sid-mixed".to_string(),
            iat: now - 100,
            exp: now + 1_000,
            touches: vec![
                FreeRefTouch {
                    worker: "0xWorkerSelf".to_string(),
                    cu: 400,
                },
                FreeRefTouch {
                    worker: "0xWorkerSameSubnet".to_string(),
                    cu: 400,
                },
                FreeRefTouch {
                    worker: "0xWorkerHonest".to_string(),
                    cu: 200,
                },
            ],
        };
        let conv = ledger
            .record_conversion("0xWorkerSelf", "203.0.113.0/24", 10_000_000, &mixed, now)
            .unwrap();
        assert_eq!(conv.blocked_touches, 2);
        assert_eq!(conv.capped_reward_micro_usdt, 500_000); // 5% di 10_000_000
        assert_eq!(conv.total_awarded_points, 500_000);
        assert_eq!(
            conv.awarded_points_by_worker.get("0xworkerhonest").copied(),
            Some(500_000)
        );

        // 3. Deduplica 90 giorni: stessa wallet entro 90 giorni rifiutata, dopo 90 giorni consentita
        let dup_err = ledger
            .record_conversion(
                "0xWorkerSelf",
                "203.0.113.0/24",
                10_000_000,
                &mixed,
                now + CONVERSION_DEDUP_WINDOW_SECS - 1,
            )
            .unwrap_err();
        assert!(dup_err.contains("90-day"));

        let after_90d = ledger
            .record_conversion(
                "0xWorkerSelf",
                "203.0.113.0/24",
                10_000_000,
                &mixed,
                now + CONVERSION_DEDUP_WINDOW_SECS,
            )
            .unwrap();
        assert_eq!(after_90d.total_awarded_points, 500_000);

        // 4. Epoch payout weights (70% Free CU + 30% Conversion Points) + proof root deterministico
        let epoch = ledger.compute_epoch_payout_weights(1);
        assert_eq!(epoch.shares.len(), 3);
        assert!(epoch.epoch_proof_root.starts_with("0x"));
        assert_eq!(epoch.epoch_proof_root.len(), 66);

        let honest_share = epoch
            .shares
            .iter()
            .find(|s| s.worker == "0xworkerhonest")
            .unwrap();
        // Free CU: 1/3 * 0.70 = 0.2333; Conversion: 1/1 * 0.30 = 0.30 -> ~0.5333 (5333 bps)
        assert!((honest_share.combined_weight - (0.70 / 3.0 + 0.30)).abs() < 1e-6);
        assert_eq!(
            epoch.epoch_proof_root,
            ledger.compute_epoch_payout_weights(1).epoch_proof_root
        );
    }
}
