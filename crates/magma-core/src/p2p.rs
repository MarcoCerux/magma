//! Modulo P2P multi-worker (`KZ-010` / `RM-04` — target `v0.3.0-p2p`) in puro Rust `std`.
//!
//! Implementa:
//! - Astrazione di trasporto (`DirectHttp` / `HolepunchRelay` outbound-only per NAT traversal);
//! - Heartbeat firmati WDK/EIP-191 con formato canonico identico al runtime Node.js;
//! - Registro multi-worker deterministico (`PeerRegistry`) con anti-replay (finestra temporale + nonce monotono);
//! - Anti-Sybil Telemetry (telemetria hardware impossibile + fingerprint duplicati su wallet diversi);
//! - Multi-worker routing con failover automatico e 0% downgrade;
//! - Spot-Check anti-downgrade con quarantena immediata e flag `slash_candidate` per `slashForFraud()`.

use std::collections::HashMap;
use std::net::IpAddr;

use crate::net_http::json_escape;

/// Finestra massima consentita di skew temporale per un heartbeat (secondi).
pub const MAX_HEARTBEAT_SKEW_SECS: u64 = 120;

/// Soglia massima plausibile di throughput per singolo nodo consumer/workstation (tok/s).
pub const MAX_PLAUSIBLE_TOK_PER_SEC: f32 = 2000.0;

/// TTL predefinito di un peer prima di essere considerato stale/inattivo (secondi).
pub const DEFAULT_PEER_TTL_SECS: u64 = 180;

/// Bonus massimo accumulabile per gli spot-check superati nello score di routing.
pub const MAX_SPOT_CHECK_BONUS: f64 = 10.0;

/// Astrazione del trasporto di rete usato dal Worker per ricevere richieste dal Trust Node.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransportKind {
    /// Connessione HTTP diretta (LAN / porta pubblica / localhost).
    DirectHttp,
    /// Tunnel relay outbound-only per Worker dietro NAT / firewall domestico (es. Holepunch/Hyperswarm).
    HolepunchRelay { relay_url: String, peer_id: String },
}

impl TransportKind {
    /// Rappresentazione canonica wire-level identica tra Rust e Node.js.
    pub fn as_wire_str(&self) -> &'static str {
        match self {
            TransportKind::DirectHttp => "direct-http",
            TransportKind::HolepunchRelay { .. } => "holepunch-relay",
        }
    }

    /// Costruisce un `TransportKind` dai campi wire JSON (`transport_mode`, `relay_url`, `peer_id`).
    pub fn from_wire(
        transport_mode: Option<&str>,
        relay_url: Option<String>,
        peer_id: Option<String>,
    ) -> Self {
        let mode = transport_mode.unwrap_or("direct-http").trim();
        let relay = relay_url.unwrap_or_default();
        let peer = peer_id.unwrap_or_default();
        if mode.eq_ignore_ascii_case("holepunch-relay") || !relay.is_empty() {
            TransportKind::HolepunchRelay {
                relay_url: relay,
                peer_id: peer,
            }
        } else {
            TransportKind::DirectHttp
        }
    }

    /// Serializza il trasporto in JSON compatto (pure `std`, zero serde).
    pub fn to_json(&self) -> String {
        match self {
            TransportKind::DirectHttp => "{\"transport_mode\":\"direct-http\"}".to_string(),
            TransportKind::HolepunchRelay { relay_url, peer_id } => format!(
                "{{\"transport_mode\":\"holepunch-relay\",\"relay_url\":\"{}\",\"peer_id\":\"{}\"}}",
                json_escape(relay_url),
                json_escape(peer_id)
            ),
        }
    }
}

/// Heartbeat periodico firmato WDK/EIP-191 inviato da un Worker al Trust Node.
#[derive(Debug, Clone, PartialEq)]
pub struct SignedHeartbeat {
    pub worker: String,
    pub endpoint: String,
    pub gpu: String,
    pub vram_total_mib: u32,
    pub vram_free_mib: u32,
    pub temp_c: u8,
    pub ac_power: bool,
    pub tok_per_sec: f32,
    pub eligible_models: Vec<String>,
    pub hardware_fingerprint: String,
    pub timestamp_secs: u64,
    pub nonce: u64,
    pub transport: TransportKind,
    pub signature: String,
}

impl SignedHeartbeat {
    /// Messaggio canonico identico byte-per-byte a quello firmato/verificato in Node.js (EIP-191):
    /// `magma-hb:v1|{worker.to_lowercase()}|{endpoint}|{gpu}|{vram_free_mib}|{temp_c}|{ac_power}|{tok_per_sec_rounded}|{models_csv}|{timestamp_secs}|{nonce}|{transport.as_wire_str()}`
    pub fn canonical_message(&self) -> String {
        let tok_per_sec_rounded = if self.tok_per_sec.is_finite() {
            self.tok_per_sec.round() as i64
        } else {
            0
        };
        let models_csv = self.eligible_models.join(",");
        format!(
            "magma-hb:v1|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
            self.worker.to_lowercase(),
            self.endpoint,
            self.gpu,
            self.vram_free_mib,
            self.temp_c,
            self.ac_power,
            tok_per_sec_rounded,
            models_csv,
            self.timestamp_secs,
            self.nonce,
            self.transport.as_wire_str()
        )
    }

    /// Serializza l'heartbeat completo in JSON compatto per `POST /heartbeat`.
    pub fn to_wire_json(&self, max_class: &str) -> String {
        let models_json = self
            .eligible_models
            .iter()
            .map(|m| format!("\"{}\"", json_escape(m)))
            .collect::<Vec<_>>()
            .join(",");
        let (relay_url, peer_id) = match &self.transport {
            TransportKind::DirectHttp => ("", ""),
            TransportKind::HolepunchRelay { relay_url, peer_id } => {
                (relay_url.as_str(), peer_id.as_str())
            }
        };
        format!(
            "{{\"worker\":\"{}\",\"endpoint\":\"{}\",\"gpu\":\"{}\",\"vram_total_mib\":{},\"vram_free_mib\":{},\"temp_c\":{},\"ac_power\":{},\"max_class\":\"{}\",\"tok_per_sec\":{:.1},\"eligible_models\":[{models_json}],\"hardware_fingerprint\":\"{}\",\"timestamp_secs\":{},\"nonce\":{},\"transport_mode\":\"{}\",\"relay_url\":\"{}\",\"peer_id\":\"{}\",\"signature\":\"{}\"}}",
            json_escape(&self.worker),
            json_escape(&self.endpoint),
            json_escape(&self.gpu),
            self.vram_total_mib,
            self.vram_free_mib,
            self.temp_c,
            self.ac_power,
            json_escape(max_class),
            self.tok_per_sec,
            json_escape(&self.hardware_fingerprint),
            self.timestamp_secs,
            self.nonce,
            self.transport.as_wire_str(),
            json_escape(relay_url),
            json_escape(peer_id),
            json_escape(&self.signature)
        )
    }
}

/// Stato di quarantena/salute di un Worker nel registro P2P.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkerQuarantineState {
    Healthy,
    Quarantined {
        reason: String,
        slash_candidate: bool,
    },
}

impl WorkerQuarantineState {
    pub fn is_healthy(&self) -> bool {
        matches!(self, WorkerQuarantineState::Healthy)
    }

    pub fn slash_candidate(&self) -> bool {
        match self {
            WorkerQuarantineState::Healthy => false,
            WorkerQuarantineState::Quarantined {
                slash_candidate, ..
            } => *slash_candidate,
        }
    }

    pub fn reason(&self) -> &str {
        match self {
            WorkerQuarantineState::Healthy => "",
            WorkerQuarantineState::Quarantined { reason, .. } => reason.as_str(),
        }
    }
}

/// Risultato di uno spot-check anti-downgrade eseguito dal Trust Node su un Worker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpotCheckResult {
    pub passed: bool,
    pub reason: String,
    pub slash_candidate: bool,
}

/// Deriva la subnet normalizzata da un indirizzo IP (per difesa Anti-Self-Farming / Anti-Self-Referral):
/// - IPv4 loopback (`127.x.y.z`) o IPv6 loopback (`::1`) -> `"loopback"`
/// - IPv4 -> primi 3 ottetti `/24` (es. `"192.168.1.42"` -> `"192.168.1.0/24"`)
/// - IPv6 -> primi 3 gruppi `/48` (es. `"2001:db8:abcd::1"` -> `"2001:db8:abcd::/48"`)
pub fn derive_ip_subnet(ip: &str) -> String {
    let trimmed = ip.trim();
    if trimmed.is_empty() {
        return "unknown".to_string();
    }
    // Rimuove eventuale bracket IPv6 o porta (`[2001:db8::1]:443` oppure `192.168.1.42:7800`)
    let cleaned = if let Some(rest) = trimmed.strip_prefix('[') {
        rest.split(']').next().unwrap_or(rest)
    } else if trimmed.matches(':').count() == 1 {
        trimmed.split(':').next().unwrap_or(trimmed)
    } else {
        trimmed
    };

    match cleaned.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => {
            if v4.is_loopback() {
                "loopback".to_string()
            } else {
                let [a, b, c, _] = v4.octets();
                format!("{a}.{b}.{c}.0/24")
            }
        }
        Ok(IpAddr::V6(v6)) => {
            if v6.is_loopback() {
                "loopback".to_string()
            } else if let Some(v4) = v6.to_ipv4_mapped() {
                if v4.is_loopback() {
                    "loopback".to_string()
                } else {
                    let [a, b, c, _] = v4.octets();
                    format!("{a}.{b}.{c}.0/24")
                }
            } else {
                let [g0, g1, g2, ..] = v6.segments();
                format!("{g0:x}:{g1:x}:{g2:x}::/48")
            }
        }
        Err(_) => cleaned.to_ascii_lowercase(),
    }
}

/// Calcola il boost sub-lineare (logaritmico) da stake del Worker, cappato a `2.0x`
/// per premiare il capitale in stake senza mai mandare in starvation i Worker a 0 capitale.
pub fn sublinear_stake_boost(worker_staked_usdt: f64) -> f64 {
    let safe_stake = if worker_staked_usdt.is_finite() {
        worker_staked_usdt.max(0.0)
    } else {
        0.0
    };
    (1.0 + 0.25 * (1.0 + safe_stake / 100.0).ln()).min(2.0)
}

/// Stato persistito di un Worker peer nel `PeerRegistry`.
#[derive(Debug, Clone, PartialEq)]
pub struct PeerRecord {
    pub worker: String,
    pub endpoint: String,
    pub gpu: String,
    pub vram_total_mib: u32,
    pub vram_free_mib: u32,
    pub temp_c: u8,
    pub ac_power: bool,
    pub tok_per_sec: f32,
    pub eligible_models: Vec<String>,
    pub hardware_fingerprint: String,
    pub transport: TransportKind,
    pub last_seen_secs: u64,
    pub last_nonce: u64,
    pub sig_verified: bool,
    pub quarantine: WorkerQuarantineState,
    pub spot_checks_passed: u32,
    pub spot_checks_failed: u32,
    pub spot_check_bonus: f64,
    pub active_model: String,
    pub active_jobs: u32,
    pub max_concurrent_jobs: u32,
    pub worker_staked_usdt: f64,
    pub peer_ip: String,
    pub peer_subnet: String,
    swrr_current_weight: f64,
}

impl PeerRecord {
    /// Calcola lo score deterministico di routing legacy (`tok_per_sec - temp_c * 0.2 + spot_check_bonus`).
    pub fn routing_score(&self) -> f64 {
        (self.tok_per_sec as f64) - (self.temp_c as f64 * 0.2) + self.spot_check_bonus
    }

    /// Calcola il peso effettivo di routing KZ-020 (parità 1:1 con Node `p2p-mesh.mjs`):
    /// `reliability * speed_factor * warm_vram * stake_boost`.
    pub fn effective_routing_weight(&self, requested_model: &str) -> f64 {
        let reliability = (1.0
            + (self.spot_checks_passed as f64) * 0.05
            - (self.spot_checks_failed as f64) * 0.25)
            .clamp(0.5, 2.0);
        let thermal_penalty = ((self.temp_c as f64) - 60.0).max(0.0) * 0.01;
        let tok = if self.tok_per_sec.is_finite() {
            self.tok_per_sec as f64
        } else {
            1.0
        };
        let speed_factor = ((tok.max(1.0) / 40.0) - thermal_penalty).clamp(0.5, 2.5);
        let warm_vram = if !requested_model.is_empty() && self.active_model == requested_model {
            1.5
        } else {
            1.0
        };
        let stake_boost = sublinear_stake_boost(self.worker_staked_usdt);
        reliability * speed_factor * warm_vram * stake_boost
    }

    /// Restituisce `true` se il Worker ha almeno uno slot di esecuzione libero.
    pub fn has_free_slot(&self) -> bool {
        self.active_jobs < self.max_concurrent_jobs.max(1)
    }
}

/// Registro P2P multi-worker deterministico con difesa anti-replay, anti-Sybil e spot-check.
#[derive(Debug, Default, Clone)]
pub struct PeerRegistry {
    peers: HashMap<String, PeerRecord>,
}

impl PeerRegistry {
    pub fn new() -> Self {
        Self {
            peers: HashMap::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.peers.len()
    }

    pub fn is_empty(&self) -> bool {
        self.peers.is_empty()
    }

    pub fn get(&self, worker: &str) -> Option<&PeerRecord> {
        self.peers.get(&worker.to_lowercase())
    }

    pub fn last_nonce(&self, worker: &str) -> u64 {
        self.peers
            .get(&worker.to_lowercase())
            .map(|p| p.last_nonce)
            .unwrap_or(0)
    }

    /// Restituisce tutti i peer in ordine deterministico per indirizzo wallet.
    pub fn peers(&self) -> Vec<&PeerRecord> {
        let mut list: Vec<&PeerRecord> = self.peers.values().collect();
        list.sort_by(|a, b| a.worker.to_lowercase().cmp(&b.worker.to_lowercase()));
        list
    }

    /// Registra o aggiorna l'heartbeat di un Worker applicando verifiche di firma,
    /// anti-replay (timestamp + nonce monotono) e anti-Sybil telemetry.
    pub fn register_heartbeat(
        &mut self,
        hb: SignedHeartbeat,
        sig_verified: bool,
        require_sig: bool,
        now_secs: u64,
    ) -> Result<WorkerQuarantineState, String> {
        let worker_trimmed = hb.worker.trim();
        if worker_trimmed.is_empty() {
            return Err("Missing worker address".to_string());
        }

        if require_sig && !sig_verified {
            return Err("Invalid or missing EIP-191 signature".to_string());
        }

        if now_secs.abs_diff(hb.timestamp_secs) > MAX_HEARTBEAT_SKEW_SECS {
            return Err("Stale heartbeat timestamp".to_string());
        }

        let key = worker_trimmed.to_lowercase();
        let prev = self.peers.get(&key);

        if let Some(existing) = prev {
            if hb.nonce <= existing.last_nonce {
                return Err("Replay detected: non-monotonic nonce".to_string());
            }
        }

        let fp_trimmed = hb.hardware_fingerprint.trim();

        // Controllo Anti-Sybil Telemetry:
        // 1. Telemetria hardware fisicamente impossibile
        let impossible_telemetry = hb.vram_free_mib > hb.vram_total_mib
            || !hb.tok_per_sec.is_finite()
            || hb.tok_per_sec < 0.0
            || hb.tok_per_sec > MAX_PLAUSIBLE_TOK_PER_SEC;

        // 2. Stesso hardware_fingerprint non vuoto già attivo su un altro wallet
        let duplicate_fingerprint = !fp_trimmed.is_empty()
            && self.peers.iter().any(|(other_key, other_peer)| {
                other_key != &key
                    && !other_peer.hardware_fingerprint.trim().is_empty()
                    && other_peer.hardware_fingerprint.trim() == fp_trimmed
                    && now_secs.saturating_sub(other_peer.last_seen_secs) <= DEFAULT_PEER_TTL_SECS
            });

        // Se il worker era già in quarantena con slash_candidate (es. frode spot-check precedente),
        // un nuovo heartbeat non lo riabilita automaticamente.
        let prev_sticky_quarantine = prev.and_then(|p| match &p.quarantine {
            WorkerQuarantineState::Quarantined {
                slash_candidate: true,
                ..
            } => Some(p.quarantine.clone()),
            _ => None,
        });

        let quarantine = if impossible_telemetry {
            WorkerQuarantineState::Quarantined {
                reason: "Impossible hardware telemetry".to_string(),
                slash_candidate: true,
            }
        } else if duplicate_fingerprint {
            WorkerQuarantineState::Quarantined {
                reason: "Sybil duplicate hardware fingerprint".to_string(),
                slash_candidate: true,
            }
        } else if let Some(sticky) = prev_sticky_quarantine {
            sticky
        } else {
            WorkerQuarantineState::Healthy
        };

        let (
            spot_checks_passed,
            spot_checks_failed,
            spot_check_bonus,
            active_model,
            active_jobs,
            max_concurrent_jobs,
            worker_staked_usdt,
            peer_ip,
            peer_subnet,
            swrr_current_weight,
        ) = prev
            .map(|p| {
                (
                    p.spot_checks_passed,
                    p.spot_checks_failed,
                    p.spot_check_bonus,
                    p.active_model.clone(),
                    p.active_jobs,
                    p.max_concurrent_jobs,
                    p.worker_staked_usdt,
                    p.peer_ip.clone(),
                    p.peer_subnet.clone(),
                    p.swrr_current_weight,
                )
            })
            .unwrap_or((
                0,
                0,
                0.0,
                String::new(),
                0,
                1,
                0.0,
                String::new(),
                String::new(),
                0.0,
            ));

        let record = PeerRecord {
            worker: worker_trimmed.to_string(),
            endpoint: hb.endpoint,
            gpu: hb.gpu,
            vram_total_mib: hb.vram_total_mib,
            vram_free_mib: hb.vram_free_mib,
            temp_c: hb.temp_c,
            ac_power: hb.ac_power,
            tok_per_sec: hb.tok_per_sec,
            eligible_models: hb.eligible_models,
            hardware_fingerprint: fp_trimmed.to_string(),
            transport: hb.transport,
            last_seen_secs: now_secs,
            last_nonce: hb.nonce,
            sig_verified,
            quarantine: quarantine.clone(),
            spot_checks_passed,
            spot_checks_failed,
            spot_check_bonus,
            active_model,
            active_jobs,
            max_concurrent_jobs,
            worker_staked_usdt,
            peer_ip,
            peer_subnet,
            swrr_current_weight,
        };

        self.peers.insert(key, record);
        Ok(quarantine)
    }

    /// Registra l'IP remoto reale del Worker (da `TcpStream::peer_addr`) derivandone automaticamente la subnet.
    pub fn set_worker_network(&mut self, worker: &str, peer_ip: impl Into<String>) -> bool {
        let key = worker.trim().to_lowercase();
        let Some(peer) = self.peers.get_mut(&key) else {
            return false;
        };
        let ip = peer_ip.into();
        peer.peer_subnet = derive_ip_subnet(&ip);
        peer.peer_ip = ip;
        true
    }

    /// Imposta lo stake USDt del Worker per il boost sub-lineare (`KZ-020`).
    pub fn set_worker_stake_usdt(&mut self, worker: &str, staked_usdt: f64) -> bool {
        let key = worker.trim().to_lowercase();
        let Some(peer) = self.peers.get_mut(&key) else {
            return false;
        };
        peer.worker_staked_usdt = if staked_usdt.is_finite() {
            staked_usdt.max(0.0)
        } else {
            0.0
        };
        true
    }

    /// Imposta il carico corrente (`active_jobs`) e la capacità massima (`max_concurrent_jobs`) del Worker.
    pub fn set_worker_load(
        &mut self,
        worker: &str,
        active_jobs: u32,
        max_concurrent_jobs: u32,
    ) -> bool {
        let key = worker.trim().to_lowercase();
        let Some(peer) = self.peers.get_mut(&key) else {
            return false;
        };
        peer.active_jobs = active_jobs;
        peer.max_concurrent_jobs = max_concurrent_jobs.max(1);
        true
    }

    /// Imposta il modello attualmente caldo in VRAM sul Worker (Warm-VRAM Affinity).
    pub fn set_worker_active_model(
        &mut self,
        worker: &str,
        active_model: impl Into<String>,
    ) -> bool {
        let key = worker.trim().to_lowercase();
        let Some(peer) = self.peers.get_mut(&key) else {
            return false;
        };
        peer.active_model = active_model.into();
        true
    }

    /// Seleziona e ordina i candidati Worker idonei per un modello (primario + lista failover).
    ///
    /// Esclude peer in quarantena, stale oltre `ttl_secs`, non su rete AC, con `temp_c > max_temp_c`
    /// o privi del modello richiesto (0% downgrade garantito).
    pub fn route_model_with_failover(
        &self,
        model_id: &str,
        max_temp_c: u8,
        now_secs: u64,
        ttl_secs: u64,
    ) -> Vec<&PeerRecord> {
        let mut candidates: Vec<&PeerRecord> = self
            .peers
            .values()
            .filter(|p| p.quarantine.is_healthy())
            .filter(|p| now_secs.saturating_sub(p.last_seen_secs) <= ttl_secs)
            .filter(|p| p.ac_power && p.temp_c <= max_temp_c)
            .filter(|p| p.eligible_models.iter().any(|m| m == model_id))
            .collect();

        candidates.sort_by(|a, b| {
            b.routing_score()
                .total_cmp(&a.routing_score())
                .then_with(|| a.worker.to_lowercase().cmp(&b.worker.to_lowercase()))
        });

        candidates
    }

    /// Routing equo KZ-020: Smooth Weighted Round-Robin (Nginx SWRR) + Load-Aware +
    /// Warm-VRAM Affinity + Sub-Linear Stake Boost, con lista failover completa.
    pub fn select_fair_worker_with_failover(
        &mut self,
        model_id: &str,
        max_temp_c: u8,
        now_secs: u64,
        ttl_secs: u64,
    ) -> Vec<PeerRecord> {
        let mut eligible_keys: Vec<String> = self
            .peers
            .iter()
            .filter(|(_, p)| p.quarantine.is_healthy())
            .filter(|(_, p)| now_secs.saturating_sub(p.last_seen_secs) <= ttl_secs)
            .filter(|(_, p)| p.ac_power && p.temp_c <= max_temp_c)
            .filter(|(_, p)| p.eligible_models.iter().any(|m| m == model_id))
            .map(|(k, _)| k.clone())
            .collect();

        if eligible_keys.is_empty() {
            return Vec::new();
        }
        eligible_keys.sort();

        // 1. Load-Aware: preferisci solo peer con slot libero; se tutti saturi, scegli quelli con meno active_jobs.
        let free_keys: Vec<String> = eligible_keys
            .iter()
            .filter(|k| self.peers[*k].has_free_slot())
            .cloned()
            .collect();

        let pool_keys: Vec<String> = if !free_keys.is_empty() {
            free_keys
        } else {
            let min_jobs = eligible_keys
                .iter()
                .map(|k| self.peers[k].active_jobs)
                .min()
                .unwrap_or(0);
            eligible_keys
                .iter()
                .filter(|k| self.peers[*k].active_jobs == min_jobs)
                .cloned()
                .collect()
        };

        // 2. Nginx Smooth Weighted Round-Robin (SWRR) sul pool selezionato.
        let mut total_w = 0.0_f64;
        for k in &pool_keys {
            let peer = self.peers.get_mut(k).unwrap();
            let w = peer.effective_routing_weight(model_id);
            total_w += w;
            peer.swrr_current_weight += w;
        }

        let mut winner_key = pool_keys[0].clone();
        let mut best_cw = self.peers[&winner_key].swrr_current_weight;
        for k in pool_keys.iter().skip(1) {
            let cw = self.peers[k].swrr_current_weight;
            // pool_keys è già ordinato per worker.to_lowercase(): `>` preserva tie-break deterministico.
            if cw > best_cw {
                best_cw = cw;
                winner_key = k.clone();
            }
        }

        if let Some(winner) = self.peers.get_mut(&winner_key) {
            winner.swrr_current_weight -= total_w;
        }

        // 3. Costruisci [winner, ...failover candidati ordinati per free/load/weight decrescente].
        let mut result = Vec::with_capacity(eligible_keys.len());
        result.push(self.peers[&winner_key].clone());

        let mut others: Vec<PeerRecord> = eligible_keys
            .into_iter()
            .filter(|k| k != &winner_key)
            .map(|k| self.peers[&k].clone())
            .collect();

        others.sort_by(|a, b| {
            b.has_free_slot()
                .cmp(&a.has_free_slot())
                .then_with(|| a.active_jobs.cmp(&b.active_jobs))
                .then_with(|| {
                    b.effective_routing_weight(model_id)
                        .total_cmp(&a.effective_routing_weight(model_id))
                })
                .then_with(|| a.worker.to_lowercase().cmp(&b.worker.to_lowercase()))
        });

        result.extend(others);
        result
    }

    /// Registra l'esito di uno spot-check anti-downgrade su un Worker.
    ///
    /// Se `expected_class != observed_class || !deterministic_match`, mette immediatamente il Worker
    /// in quarantena con `slash_candidate = true` (hook pronto per `slashForFraud()`).
    pub fn record_spot_check(
        &mut self,
        worker: &str,
        expected_class: &str,
        observed_class: &str,
        deterministic_match: bool,
    ) -> Result<SpotCheckResult, String> {
        let key = worker.trim().to_lowercase();
        let peer = self
            .peers
            .get_mut(&key)
            .ok_or_else(|| format!("Worker not found: {worker}"))?;

        if expected_class != observed_class || !deterministic_match {
            peer.spot_checks_failed = peer.spot_checks_failed.saturating_add(1);
            peer.spot_check_bonus = 0.0;
            peer.quarantine = WorkerQuarantineState::Quarantined {
                reason: "Anti-downgrade spot-check failed".to_string(),
                slash_candidate: true,
            };
            Ok(SpotCheckResult {
                passed: false,
                reason: "Anti-downgrade spot-check failed".to_string(),
                slash_candidate: true,
            })
        } else {
            peer.spot_checks_passed = peer.spot_checks_passed.saturating_add(1);
            peer.spot_check_bonus =
                ((peer.spot_checks_passed as f64) * 2.0).min(MAX_SPOT_CHECK_BONUS);
            Ok(SpotCheckResult {
                passed: true,
                reason: "Spot-check passed".to_string(),
                slash_candidate: false,
            })
        }
    }
}

/// Calcola un fingerprint hardware deterministico pure-`std` (FNV-1a 64-bit) senza dipendenze esterne.
pub fn compute_hardware_fingerprint(gpu_name: &str, vram_total_mib: u64, host_tag: &str) -> String {
    let input = format!(
        "magma-hwfp:v1|{}|{}|{}",
        gpu_name.trim(),
        vram_total_mib,
        host_tag.trim()
    );
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in input.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("hwfp-{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_hb(
        worker: &str,
        endpoint: &str,
        gpu: &str,
        vram_total_mib: u32,
        vram_free_mib: u32,
        temp_c: u8,
        tok_per_sec: f32,
        eligible_models: Vec<&str>,
        hardware_fingerprint: &str,
        timestamp_secs: u64,
        nonce: u64,
    ) -> SignedHeartbeat {
        SignedHeartbeat {
            worker: worker.to_string(),
            endpoint: endpoint.to_string(),
            gpu: gpu.to_string(),
            vram_total_mib,
            vram_free_mib,
            temp_c,
            ac_power: true,
            tok_per_sec,
            eligible_models: eligible_models.into_iter().map(String::from).collect(),
            hardware_fingerprint: hardware_fingerprint.to_string(),
            timestamp_secs,
            nonce,
            transport: TransportKind::DirectHttp,
            signature: "0xsig_valid".to_string(),
        }
    }

    #[test]
    fn canonical_message_matches_nodejs_wire_format() {
        let hb = SignedHeartbeat {
            worker: "0x90F79bf6EB2c4f870365E785982E1f101E93b906".to_string(),
            endpoint: "http://127.0.0.1:7800".to_string(),
            gpu: "NVIDIA GeForce RTX 3070 Laptop GPU".to_string(),
            vram_total_mib: 8192,
            vram_free_mib: 7486,
            temp_c: 61,
            ac_power: true,
            tok_per_sec: 49.6,
            eligible_models: vec![
                "QWEN3_600M_INST_Q4".to_string(),
                "QWEN3_8B_INST_Q4_K_M".to_string(),
            ],
            hardware_fingerprint: "hwfp-rtx3070".to_string(),
            timestamp_secs: 1_700_000_100,
            nonce: 7,
            transport: TransportKind::DirectHttp,
            signature: String::new(),
        };

        assert_eq!(
            hb.canonical_message(),
            "magma-hb:v1|0x90f79bf6eb2c4f870365e785982e1f101e93b906|http://127.0.0.1:7800|NVIDIA GeForce RTX 3070 Laptop GPU|7486|61|true|50|QWEN3_600M_INST_Q4,QWEN3_8B_INST_Q4_K_M|1700000100|7|direct-http"
        );
    }

    #[test]
    fn rejects_replay_nonce_stale_timestamp_and_missing_sig_when_required() {
        let mut reg = PeerRegistry::new();
        let now = 1_700_000_500;

        // 1. Firma mancante/invalida rifiutata quando require_sig = true
        let mut unsigned = sample_hb(
            "0xWorkerA",
            "http://127.0.0.1:7800",
            "RTX 3070",
            8192,
            7500,
            58,
            52.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-a",
            now,
            1,
        );
        unsigned.signature.clear();
        let err = reg
            .register_heartbeat(unsigned.clone(), false, true, now)
            .unwrap_err();
        assert_eq!(err, "Invalid or missing EIP-191 signature");

        // 2. Stesso heartbeat senza firma accettato quando require_sig = false (retrocompatibilità!)
        let state = reg
            .register_heartbeat(unsigned.clone(), false, false, now)
            .unwrap();
        assert_eq!(state, WorkerQuarantineState::Healthy);

        // 3. Replay stesso nonce (1 <= 1) o inferiore rifiutato
        let replay_err = reg
            .register_heartbeat(unsigned.clone(), true, true, now + 5)
            .unwrap_err();
        assert_eq!(replay_err, "Replay detected: non-monotonic nonce");

        // 4. Timestamp stale (> 120s di skew nel passato o futuro) rifiutato
        let mut stale_past = unsigned.clone();
        stale_past.nonce = 2;
        stale_past.timestamp_secs = now - 121;
        assert_eq!(
            reg.register_heartbeat(stale_past, true, true, now)
                .unwrap_err(),
            "Stale heartbeat timestamp"
        );

        let mut stale_future = unsigned.clone();
        stale_future.nonce = 2;
        stale_future.timestamp_secs = now + 121;
        assert_eq!(
            reg.register_heartbeat(stale_future, true, true, now)
                .unwrap_err(),
            "Stale heartbeat timestamp"
        );

        // 5. Nonce monotono + timestamp valido + firma verificata -> accettato!
        let mut valid_next = unsigned;
        valid_next.nonce = 2;
        valid_next.timestamp_secs = now + 10;
        valid_next.signature = "0xdeadbeef".to_string();
        assert_eq!(
            reg.register_heartbeat(valid_next, true, true, now + 12)
                .unwrap(),
            WorkerQuarantineState::Healthy
        );
    }

    #[test]
    fn multi_worker_routing_and_automatic_failover_on_overheat_or_ttl_expiry() {
        let mut reg = PeerRegistry::new();
        let t0 = 2_000;

        // Worker Class S (EdgeFast)
        let worker_s = sample_hb(
            "0xWorkerClassS",
            "http://10.0.0.1:7800",
            "GTX 1650",
            4096,
            3200,
            52,
            28.0,
            vec!["QWEN3_600M_INST_Q4"],
            "hwfp-s",
            t0,
            1,
        );
        // Worker Class M primario (RTX 3070 più veloce)
        let worker_m_primary = sample_hb(
            "0xWorkerClassM1",
            "http://10.0.0.2:7800",
            "RTX 3070",
            8192,
            7400,
            60,
            65.0,
            vec!["QWEN3_600M_INST_Q4", "QWEN3_8B_INST_Q4_K_M"],
            "hwfp-m1",
            t0,
            1,
        );
        // Worker Class M backup (RTX 3060)
        let worker_m_backup = sample_hb(
            "0xWorkerClassM2",
            "http://10.0.0.3:7800",
            "RTX 3060",
            12288,
            10500,
            55,
            48.0,
            vec!["QWEN3_600M_INST_Q4", "QWEN3_8B_INST_Q4_K_M"],
            "hwfp-m2",
            t0,
            1,
        );
        // Worker Class L (RTX 4090)
        let worker_l = sample_hb(
            "0xWorkerClassL",
            "http://10.0.0.4:7800",
            "RTX 4090",
            24576,
            23000,
            58,
            115.0,
            vec![
                "QWEN3_600M_INST_Q4",
                "QWEN3_8B_INST_Q4_K_M",
                "GEMMA4_31B_MULTIMODAL_Q4_K_M",
            ],
            "hwfp-l",
            t0,
            1,
        );

        reg.register_heartbeat(worker_s, true, true, t0).unwrap();
        reg.register_heartbeat(worker_m_primary.clone(), true, true, t0)
            .unwrap();
        reg.register_heartbeat(worker_m_backup.clone(), true, true, t0)
            .unwrap();
        reg.register_heartbeat(worker_l.clone(), true, true, t0)
            .unwrap();

        // Class L modello: solo RTX 4090 idonea (0% downgrade verso Class M/S!)
        let class_l_candidates =
            reg.route_model_with_failover("GEMMA4_31B_MULTIMODAL_Q4_K_M", 78, t0 + 10, 180);
        assert_eq!(class_l_candidates.len(), 1);
        assert_eq!(class_l_candidates[0].worker, "0xWorkerClassL");

        // Class M modello: ordinato per score decrescente [4090, 3070, 3060]
        let class_m_candidates =
            reg.route_model_with_failover("QWEN3_8B_INST_Q4_K_M", 78, t0 + 10, 180);
        assert_eq!(class_m_candidates.len(), 3);
        assert_eq!(class_m_candidates[0].worker, "0xWorkerClassL");
        assert_eq!(class_m_candidates[1].worker, "0xWorkerClassM1");
        assert_eq!(class_m_candidates[2].worker, "0xWorkerClassM2");

        // Failover automatico #1: RTX 4090 sale a T_GPU = 82°C -> esclusa, subentra RTX 3070!
        let mut hot_l = worker_l;
        hot_l.temp_c = 82;
        hot_l.nonce = 2;
        hot_l.timestamp_secs = t0 + 20;
        reg.register_heartbeat(hot_l, true, true, t0 + 20).unwrap();

        let after_overheat =
            reg.route_model_with_failover("QWEN3_8B_INST_Q4_K_M", 78, t0 + 25, 180);
        assert_eq!(after_overheat.len(), 2);
        assert_eq!(after_overheat[0].worker, "0xWorkerClassM1");
        assert_eq!(after_overheat[1].worker, "0xWorkerClassM2");

        // Class L non ha più worker freschi -> lista vuota (0% downgrade!)
        assert!(reg
            .route_model_with_failover("GEMMA4_31B_MULTIMODAL_Q4_K_M", 78, t0 + 25, 180)
            .is_empty());

        // Failover automatico #2: scade il TTL di RTX 3070, mentre RTX 3060 rinnova l'heartbeat
        let mut fresh_backup = worker_m_backup;
        fresh_backup.nonce = 2;
        fresh_backup.timestamp_secs = t0 + 200;
        reg.register_heartbeat(fresh_backup, true, true, t0 + 200)
            .unwrap();

        let after_ttl = reg.route_model_with_failover("QWEN3_8B_INST_Q4_K_M", 78, t0 + 210, 180);
        assert_eq!(after_ttl.len(), 1);
        assert_eq!(after_ttl[0].worker, "0xWorkerClassM2");
    }

    #[test]
    fn anti_sybil_quarantines_duplicate_fingerprint_and_impossible_telemetry() {
        let mut reg = PeerRegistry::new();
        let now = 5_000;

        // 1. Worker legittimo registra il proprio fingerprint
        let legit = sample_hb(
            "0xLegitWorker",
            "http://10.0.1.1:7800",
            "RTX 4090",
            24576,
            22000,
            60,
            110.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-unique-rig-01",
            now,
            1,
        );
        assert_eq!(
            reg.register_heartbeat(legit, true, true, now).unwrap(),
            WorkerQuarantineState::Healthy
        );

        // 2. Secondo wallet Sybil clona lo stesso hardware_fingerprint -> quarantena + slash_candidate
        let sybil = sample_hb(
            "0xSybilClone",
            "http://10.0.1.2:7800",
            "RTX 4090",
            24576,
            22000,
            60,
            110.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-unique-rig-01",
            now + 5,
            1,
        );
        let sybil_state = reg.register_heartbeat(sybil, true, true, now + 5).unwrap();
        assert_eq!(
            sybil_state,
            WorkerQuarantineState::Quarantined {
                reason: "Sybil duplicate hardware fingerprint".to_string(),
                slash_candidate: true,
            }
        );

        // 3. Worker con VRAM impossibile (free > total) -> quarantena + slash_candidate
        let fake_vram = sample_hb(
            "0xFakeVramWorker",
            "http://10.0.1.3:7800",
            "RTX 9999 Fake",
            8192,
            16384, // free > total!
            45,
            90.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-fake-vram",
            now + 10,
            1,
        );
        let fake_vram_state = reg
            .register_heartbeat(fake_vram, true, true, now + 10)
            .unwrap();
        assert_eq!(
            fake_vram_state,
            WorkerQuarantineState::Quarantined {
                reason: "Impossible hardware telemetry".to_string(),
                slash_candidate: true,
            }
        );

        // 4. Worker con tok/s impossibile (> 2000) -> quarantena + slash_candidate
        let fake_speed = sample_hb(
            "0xFakeSpeedWorker",
            "http://10.0.1.4:7800",
            "RTX 4090",
            24576,
            22000,
            45,
            2500.5,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-fake-speed",
            now + 12,
            1,
        );
        let fake_speed_state = reg
            .register_heartbeat(fake_speed, true, true, now + 12)
            .unwrap();
        assert!(fake_speed_state.slash_candidate());
        assert_eq!(fake_speed_state.reason(), "Impossible hardware telemetry");

        // Il routing restituisce SOLO il worker legittimo!
        let routed = reg.route_model_with_failover("GEMMA4_31B_MULTIMODAL_Q4_K_M", 78, now + 15, 180);
        assert_eq!(routed.len(), 1);
        assert_eq!(routed[0].worker, "0xLegitWorker");
    }

    #[test]
    fn failed_anti_downgrade_spot_check_quarantines_and_excludes_from_routing() {
        let mut reg = PeerRegistry::new();
        let now = 9_000;

        let cheater = sample_hb(
            "0xCheatingWorker",
            "http://10.0.2.1:7800",
            "RTX 4090",
            24576,
            22000,
            55,
            120.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-cheater",
            now,
            1,
        );
        let honest = sample_hb(
            "0xHonestWorker",
            "http://10.0.2.2:7800",
            "RTX 4090",
            24576,
            22000,
            60,
            105.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-honest",
            now,
            1,
        );
        reg.register_heartbeat(cheater.clone(), true, true, now)
            .unwrap();
        reg.register_heartbeat(honest, true, true, now).unwrap();

        // Prima dello spot-check il cheater (più veloce) è primo
        let before =
            reg.route_model_with_failover("GEMMA4_31B_MULTIMODAL_Q4_K_M", 78, now + 5, 180);
        assert_eq!(before[0].worker, "0xCheatingWorker");

        // Spot-check superato su honest -> ottiene bonus
        let pass = reg
            .record_spot_check("0xHonestWorker", "Workstation", "Workstation", true)
            .unwrap();
        assert!(pass.passed);
        assert!(!pass.slash_candidate);

        // Spot-check fallito sul cheater (ha servito EdgeFast invece di Workstation!)
        let fail = reg
            .record_spot_check("0xCheatingWorker", "Workstation", "EdgeFast", false)
            .unwrap();
        assert!(!fail.passed);
        assert!(fail.slash_candidate);
        assert_eq!(fail.reason, "Anti-downgrade spot-check failed");

        // Anche inviando un nuovo heartbeat valido, resta in quarantena e escluso dal routing
        let mut cheater_retry = cheater;
        cheater_retry.nonce = 2;
        cheater_retry.timestamp_secs = now + 10;
        let state_after = reg
            .register_heartbeat(cheater_retry, true, true, now + 10)
            .unwrap();
        assert!(!state_after.is_healthy());
        assert!(state_after.slash_candidate());

        let after =
            reg.route_model_with_failover("GEMMA4_31B_MULTIMODAL_Q4_K_M", 78, now + 15, 180);
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].worker, "0xHonestWorker");
    }

    #[test]
    fn holepunch_relay_transport_serializes_wire_and_json_correctly() {
        let transport = TransportKind::HolepunchRelay {
            relay_url: "wss://relay.magma.crypto/holepunch".to_string(),
            peer_id: "peer-rtx3070-nat01".to_string(),
        };
        assert_eq!(transport.as_wire_str(), "holepunch-relay");
        assert_eq!(
            transport.to_json(),
            r#"{"transport_mode":"holepunch-relay","relay_url":"wss://relay.magma.crypto/holepunch","peer_id":"peer-rtx3070-nat01"}"#
        );

        let hb = SignedHeartbeat {
            worker: "0xNatWorker".to_string(),
            endpoint: "holepunch://peer-rtx3070-nat01".to_string(),
            gpu: "RTX 3070".to_string(),
            vram_total_mib: 8192,
            vram_free_mib: 7200,
            temp_c: 59,
            ac_power: true,
            tok_per_sec: 51.0,
            eligible_models: vec!["QWEN3_8B_INST_Q4_K_M".to_string()],
            hardware_fingerprint: "hwfp-nat".to_string(),
            timestamp_secs: 1_700_001_000,
            nonce: 3,
            transport: transport.clone(),
            signature: "0xabc123".to_string(),
        };

        assert!(hb.canonical_message().ends_with("|3|holepunch-relay"));
        let wire_json = hb.to_wire_json("LaptopGpu");
        assert!(wire_json.contains(r#""transport_mode":"holepunch-relay""#));
        assert!(wire_json.contains(r#""relay_url":"wss://relay.magma.crypto/holepunch""#));
        assert!(wire_json.contains(r#""peer_id":"peer-rtx3070-nat01""#));

        // Roundtrip from_wire
        let parsed = TransportKind::from_wire(
            Some("holepunch-relay"),
            Some("wss://relay.magma.crypto/holepunch".to_string()),
            Some("peer-rtx3070-nat01".to_string()),
        );
        assert_eq!(parsed, transport);
        assert_eq!(
            TransportKind::from_wire(None, None, None),
            TransportKind::DirectHttp
        );
    }

    #[test]
    fn swrr_distributes_equally_across_four_identical_workers() {
        let mut reg = PeerRegistry::new();
        let now = 20_000;
        let workers = ["0xWorker1", "0xWorker2", "0xWorker3", "0xWorker4"];

        for (idx, w) in workers.iter().enumerate() {
            let hb = sample_hb(
                w,
                &format!("http://10.0.10.{}:7800", idx + 1),
                "RTX 3070",
                8192,
                7400,
                60,
                50.0,
                vec!["QWEN3_8B_INST_Q4_K_M"],
                &format!("hwfp-eq-{idx}"),
                now,
                1,
            );
            reg.register_heartbeat(hb, true, true, now).unwrap();
        }

        let mut counts: HashMap<String, usize> = HashMap::new();
        for _ in 0..100 {
            let picked =
                reg.select_fair_worker_with_failover("QWEN3_8B_INST_Q4_K_M", 78, now + 5, 180);
            assert_eq!(picked.len(), 4);
            *counts.entry(picked[0].worker.clone()).or_insert(0) += 1;
        }

        for w in workers {
            assert_eq!(
                counts.get(w).copied().unwrap_or(0),
                25,
                "Distribuzione SWRR non equa su {w}: {counts:?}"
            );
        }
    }

    #[test]
    fn sublinear_stake_and_reliability_boost_rewards_trust_without_starving_zero_capital_workers() {
        // Verifica formula sub-lineare e cap assoluto a 2.0x
        assert!((sublinear_stake_boost(0.0) - 1.0).abs() < 1e-9);
        assert!(sublinear_stake_boost(100.0) > 1.15 && sublinear_stake_boost(100.0) < 1.20);
        assert!((sublinear_stake_boost(10_000.0) - 2.0).abs() < 1e-9);
        assert!((sublinear_stake_boost(1_000_000.0) - 2.0).abs() < 1e-9);

        let mut reg = PeerRegistry::new();
        let now = 21_000;

        // 1 worker con stake alto (cap 2.0x) + spot-check passati, e 3 worker a 0 capitale
        let specs = [
            ("0xTrustedStaker", "hwfp-trust"),
            ("0xZeroCap1", "hwfp-zero1"),
            ("0xZeroCap2", "hwfp-zero2"),
            ("0xZeroCap3", "hwfp-zero3"),
        ];
        for (idx, (w, fp)) in specs.iter().enumerate() {
            let hb = sample_hb(
                w,
                &format!("http://10.0.11.{}:7800", idx + 1),
                "RTX 3070",
                8192,
                7400,
                60,
                50.0,
                vec!["QWEN3_8B_INST_Q4_K_M"],
                fp,
                now,
                1,
            );
            reg.register_heartbeat(hb, true, true, now).unwrap();
        }

        assert!(reg.set_worker_stake_usdt("0xTrustedStaker", 50_000.0));
        for _ in 0..8 {
            reg.record_spot_check("0xTrustedStaker", "LaptopGpu", "LaptopGpu", true)
                .unwrap();
        }

        let mut counts: HashMap<String, usize> = HashMap::new();
        for _ in 0..100 {
            let picked =
                reg.select_fair_worker_with_failover("QWEN3_8B_INST_Q4_K_M", 78, now + 5, 180);
            *counts.entry(picked[0].worker.clone()).or_insert(0) += 1;
        }

        let trusted_hits = counts.get("0xTrustedStaker").copied().unwrap_or(0);
        let z1 = counts.get("0xZeroCap1").copied().unwrap_or(0);
        let z2 = counts.get("0xZeroCap2").copied().unwrap_or(0);
        let z3 = counts.get("0xZeroCap3").copied().unwrap_or(0);

        assert!(
            trusted_hits > z1 * 2,
            "TrustedStaker dovrebbe vincere significativamente di più: {counts:?}"
        );
        assert!(z1 >= 10, "ZeroCap1 in starvation: {counts:?}");
        assert!(z2 >= 10, "ZeroCap2 in starvation: {counts:?}");
        assert!(z3 >= 10, "ZeroCap3 in starvation: {counts:?}");
    }

    #[test]
    fn load_aware_routing_skips_busy_worker_for_free_peers() {
        let mut reg = PeerRegistry::new();
        let now = 22_000;

        // Primario molto veloce ma occupato (1/1 job attivo)
        let busy_fast = sample_hb(
            "0xBusy4090",
            "http://10.0.12.1:7800",
            "RTX 4090",
            24576,
            22000,
            55,
            120.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-busy-4090",
            now,
            1,
        );
        let free_a = sample_hb(
            "0xFree3070A",
            "http://10.0.12.2:7800",
            "RTX 3070",
            8192,
            7400,
            60,
            50.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-free-a",
            now,
            1,
        );
        let free_b = sample_hb(
            "0xFree3070B",
            "http://10.0.12.3:7800",
            "RTX 3070",
            8192,
            7400,
            60,
            50.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-free-b",
            now,
            1,
        );

        reg.register_heartbeat(busy_fast, true, true, now).unwrap();
        reg.register_heartbeat(free_a, true, true, now).unwrap();
        reg.register_heartbeat(free_b, true, true, now).unwrap();
        assert!(reg.set_worker_load("0xBusy4090", 1, 1));
        assert!(reg.set_worker_stake_usdt("0xBusy4090", 50_000.0));

        // 1. Con peer liberi disponibili, 0xBusy4090 non viene mai scelto come primario ed è in coda failover
        for _ in 0..10 {
            let picked =
                reg.select_fair_worker_with_failover("QWEN3_8B_INST_Q4_K_M", 78, now + 5, 180);
            assert_eq!(picked.len(), 3);
            assert_ne!(picked[0].worker, "0xBusy4090");
            assert_eq!(picked[2].worker, "0xBusy4090");
        }

        // 2. Se TUTTI sono saturi, sceglie quelli col minor active_jobs
        assert!(reg.set_worker_load("0xBusy4090", 1, 1));
        assert!(reg.set_worker_load("0xFree3070A", 3, 1));
        assert!(reg.set_worker_load("0xFree3070B", 2, 1));
        let all_busy =
            reg.select_fair_worker_with_failover("QWEN3_8B_INST_Q4_K_M", 78, now + 5, 180);
        assert_eq!(all_busy[0].worker, "0xBusy4090");
    }

    #[test]
    fn warm_vram_affinity_boosts_worker_with_model_already_loaded() {
        let mut reg = PeerRegistry::new();
        let now = 23_000;

        let warm = sample_hb(
            "0xWarmWorker",
            "http://10.0.13.1:7800",
            "RTX 3070",
            8192,
            7400,
            60,
            50.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-warm",
            now,
            1,
        );
        let cold = sample_hb(
            "0xColdWorker",
            "http://10.0.13.2:7800",
            "RTX 3070",
            8192,
            7400,
            60,
            50.0,
            vec!["QWEN3_8B_INST_Q4_K_M"],
            "hwfp-cold",
            now,
            1,
        );

        reg.register_heartbeat(warm, true, true, now).unwrap();
        reg.register_heartbeat(cold, true, true, now).unwrap();
        assert!(reg.set_worker_active_model("0xWarmWorker", "QWEN3_8B_INST_Q4_K_M"));

        let warm_w = reg
            .get("0xWarmWorker")
            .unwrap()
            .effective_routing_weight("QWEN3_8B_INST_Q4_K_M");
        let cold_w = reg
            .get("0xColdWorker")
            .unwrap()
            .effective_routing_weight("QWEN3_8B_INST_Q4_K_M");
        assert!((warm_w / cold_w - 1.5).abs() < 1e-9);

        let mut warm_hits = 0usize;
        let mut cold_hits = 0usize;
        for _ in 0..100 {
            let picked =
                reg.select_fair_worker_with_failover("QWEN3_8B_INST_Q4_K_M", 78, now + 5, 180);
            if picked[0].worker == "0xWarmWorker" {
                warm_hits += 1;
            } else {
                cold_hits += 1;
            }
        }
        // Ratio 1.5 : 1.0 -> 60% vs 40%
        assert_eq!(warm_hits, 60);
        assert_eq!(cold_hits, 40);
    }

    #[test]
    fn quarantined_or_uneligible_worker_never_selected_even_with_high_stake() {
        let mut reg = PeerRegistry::new();
        let now = 24_000;

        // 1. Worker con stake altissimo ma messo in quarantena da spot-check fallito
        let quarantined = sample_hb(
            "0xQuarantinedWhale",
            "http://10.0.14.1:7800",
            "RTX 4090",
            24576,
            22000,
            55,
            120.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-q-whale",
            now,
            1,
        );
        // 2. Worker con stake altissimo ma NON eligibile per il modello Class L
        let uneligible = sample_hb(
            "0xSmallWhale",
            "http://10.0.14.2:7800",
            "RTX 3070",
            8192,
            7400,
            55,
            60.0,
            vec!["QWEN3_600M_INST_Q4"],
            "hwfp-s-whale",
            now,
            1,
        );
        // 3. Unico worker sano ed eligibile, con 0 stake
        let honest = sample_hb(
            "0xHonestZeroStake",
            "http://10.0.14.3:7800",
            "RTX 4090",
            24576,
            22000,
            62,
            95.0,
            vec!["GEMMA4_31B_MULTIMODAL_Q4_K_M"],
            "hwfp-honest-0",
            now,
            1,
        );

        reg.register_heartbeat(quarantined, true, true, now)
            .unwrap();
        reg.register_heartbeat(uneligible, true, true, now).unwrap();
        reg.register_heartbeat(honest, true, true, now).unwrap();

        assert!(reg.set_worker_stake_usdt("0xQuarantinedWhale", 1_000_000.0));
        assert!(reg.set_worker_stake_usdt("0xSmallWhale", 1_000_000.0));
        assert!(reg.set_worker_active_model(
            "0xQuarantinedWhale",
            "GEMMA4_31B_MULTIMODAL_Q4_K_M"
        ));
        reg.record_spot_check("0xQuarantinedWhale", "Workstation", "EdgeFast", false)
            .unwrap();

        for _ in 0..20 {
            let picked = reg.select_fair_worker_with_failover(
                "GEMMA4_31B_MULTIMODAL_Q4_K_M",
                78,
                now + 5,
                180,
            );
            assert_eq!(picked.len(), 1);
            assert_eq!(picked[0].worker, "0xHonestZeroStake");
        }
    }
}
