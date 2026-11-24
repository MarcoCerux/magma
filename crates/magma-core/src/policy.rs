//! Motore decisionale Pre-Flight Hardware/Termico + Human-in-the-Loop (HITL).

use crate::task::MicroUsdt;
use crate::tokenomics::{TrustTier, MICRO_USDT_PER_UNIT};

/// Snapshot istantaneo dello stato hardware del PC Worker.
#[derive(Debug, Clone)]
pub struct HardwareSnapshot {
    pub gpu_name: String,
    pub vram_total_mib: u64,
    pub vram_free_mib: u64,
    pub gpu_temp_celsius: u32,
    pub gpu_utilization_pct: u32,
    pub on_ac_power: bool,
    /// Velocità locale misurata dal benchmark QVAC (es. unità/secondo o token/secondo).
    pub local_throughput_units_per_sec: f64,
}

/// Profilo di una proposta di cottimo in arrivo da un Trust Network.
#[derive(Debug, Clone)]
pub struct TaskOffer {
    pub task_id: u64,
    pub network_name: String,
    pub tier: TrustTier,
    pub model_name: String,
    pub required_vram_mib: u64,
    pub work_units: u64,
    pub lease_duration_secs: u64,
    pub net_worker_reward_micro_usdt: MicroUsdt,
    pub is_bounty: bool,
}

/// Preferenze configurate dall'utente proprietario del PC.
#[derive(Debug, Clone)]
pub struct HitlPolicy {
    /// Sotto questa durata stimata (es. 30 min), accetta automaticamente se i check sono verdi.
    pub auto_accept_max_minutes: u64,
    /// Compenso minimo orario desiderato (in micro-USDt/ora).
    pub min_reward_micro_usdt_per_hour: MicroUsdt,
    /// Temperatura massima di partenza consentita (°C).
    pub max_start_temp_celsius: u32,
    /// Richiede alimentazione a corrente (consigliato su laptop).
    pub require_ac_power: bool,
}

impl Default for HitlPolicy {
    fn default() -> Self {
        Self {
            auto_accept_max_minutes: 30,
            min_reward_micro_usdt_per_hour: 1_500_000, // 1.50 USDt/ora minimo
            max_start_temp_celsius: 74,
            require_ac_power: true,
        }
    }
}

/// Esito della valutazione Pre-Flight + HITL.
#[derive(Debug, Clone, PartialEq)]
pub enum PreflightDecision {
    /// Hardware idoneo e durata entro soglia automatica: procedi con `claimTask()`.
    AutoAccept {
        estimated_minutes: u64,
        estimated_usdt_per_hour: f64,
    },
    /// Hardware idoneo, ma serve consenso esplicito dell'utente (es. > 30 min).
    AskHuman {
        estimated_minutes: u64,
        estimated_usdt_per_hour: f64,
        reason: String,
    },
    /// Macchina non idonea o non conveniente: rifiuto silenzioso prima di candidarsi.
    Reject {
        reason: String,
    },
}

/// Valuta se la macchina può portare a termine il cottimo in sicurezza e se chiedere conferma HITL.
pub fn evaluate_offer(
    hw: &HardwareSnapshot,
    offer: &TaskOffer,
    policy: &HitlPolicy,
) -> PreflightDecision {
    // 1. Alimentazione
    if policy.require_ac_power && !hw.on_ac_power {
        return PreflightDecision::Reject {
            reason: "PC a batteria: policy richiede alimentazione AC".into(),
        };
    }

    // 2. Controllo termico preventivo
    if hw.gpu_temp_celsius > policy.max_start_temp_celsius {
        return PreflightDecision::Reject {
            reason: format!(
                "Temperatura GPU troppo alta ({}°C > soglia {}°C)",
                hw.gpu_temp_celsius, policy.max_start_temp_celsius
            ),
        };
    }

    // 3. Controllo VRAM con margine di sicurezza 15%
    let required_with_margin = (offer.required_vram_mib as f64 * 1.15).ceil() as u64;
    if hw.vram_free_mib < required_with_margin {
        return PreflightDecision::Reject {
            reason: format!(
                "VRAM libera insufficiente ({} MiB disponibili, richiesti {} MiB con margine 15%)",
                hw.vram_free_mib, required_with_margin
            ),
        };
    }

    // 4. Stima durata con margine prudenziale 20%
    if hw.local_throughput_units_per_sec <= 0.0 {
        return PreflightDecision::Reject {
            reason: "Throughput locale non calibrato".into(),
        };
    }
    let estimated_secs = ((offer.work_units as f64 / hw.local_throughput_units_per_sec) * 1.20).ceil() as u64;
    let max_safe_secs = (offer.lease_duration_secs as f64 * 0.85).floor() as u64;

    if estimated_secs > max_safe_secs {
        return PreflightDecision::Reject {
            reason: format!(
                "Rischio scadenza cottimo: stimati {} min, limite sicuro {} min (deadline {} min)",
                estimated_secs / 60,
                max_safe_secs / 60,
                offer.lease_duration_secs / 60
            ),
        };
    }

    let estimated_minutes = estimated_secs.div_ceil(60).max(1);
    let hours = estimated_secs as f64 / 3600.0;
    let reward_usdt = offer.net_worker_reward_micro_usdt as f64 / MICRO_USDT_PER_UNIT as f64;
    let estimated_usdt_per_hour = reward_usdt / hours;
    let min_usdt_per_hour =
        policy.min_reward_micro_usdt_per_hour as f64 / MICRO_USDT_PER_UNIT as f64;

    if estimated_usdt_per_hour < min_usdt_per_hour {
        return PreflightDecision::Reject {
            reason: format!(
                "Compenso orario stimato troppo basso ({:.2} USDt/h < minimo {:.2} USDt/h)",
                estimated_usdt_per_hour, min_usdt_per_hour
            ),
        };
    }

    // 5. Regola HITL: auto-accept se <= soglia minuti, altrimenti chiedi all'utente
    if estimated_minutes <= policy.auto_accept_max_minutes {
        PreflightDecision::AutoAccept {
            estimated_minutes,
            estimated_usdt_per_hour,
        }
    } else {
        PreflightDecision::AskHuman {
            estimated_minutes,
            estimated_usdt_per_hour,
            reason: format!(
                "Durata stimata ({} min) supera la soglia di auto-accettazione ({} min)",
                estimated_minutes, policy.auto_accept_max_minutes
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_rtx3070() -> HardwareSnapshot {
        HardwareSnapshot {
            gpu_name: "NVIDIA GeForce RTX 3070 Laptop GPU".into(),
            vram_total_mib: 8192,
            vram_free_mib: 7200,
            gpu_temp_celsius: 58,
            gpu_utilization_pct: 5,
            on_ac_power: true,
            local_throughput_units_per_sec: 50.0, // es. 50 tok/s
        }
    }

    #[test]
    fn auto_accepts_task_under_30_minutes() {
        let hw = sample_rtx3070();
        let policy = HitlPolicy::default();
        let offer = TaskOffer {
            task_id: 1,
            network_name: "Magma Verified Alpha".into(),
            tier: TrustTier::Verified,
            model_name: "Llama-3.2-3B-Q4".into(),
            required_vram_mib: 3200,
            work_units: 50_000, // 50k / 50 = 1000s * 1.2 = 1200s = 20 min
            lease_duration_secs: 3600,
            net_worker_reward_micro_usdt: 8_000_000, // 8.00 USDt
            is_bounty: false,
        };

        let decision = evaluate_offer(&hw, &offer, &policy);
        assert!(matches!(
            decision,
            PreflightDecision::AutoAccept {
                estimated_minutes: 20,
                ..
            }
        ));
    }

    #[test]
    fn asks_human_when_over_30_minutes() {
        let hw = sample_rtx3070();
        let policy = HitlPolicy::default();
        let offer = TaskOffer {
            task_id: 2,
            network_name: "Magma Privacy Pool".into(),
            tier: TrustTier::Privacy,
            model_name: "Qwen-7B-Q4".into(),
            required_vram_mib: 5500,
            work_units: 112_500, // 112.5k / 50 = 2250s * 1.2 = 2700s = 45 min
            lease_duration_secs: 5400,
            net_worker_reward_micro_usdt: 15_000_000, // 15.00 USDt
            is_bounty: true,
        };

        let decision = evaluate_offer(&hw, &offer, &policy);
        assert!(matches!(
            decision,
            PreflightDecision::AskHuman {
                estimated_minutes: 45,
                ..
            }
        ));
    }

    #[test]
    fn rejects_if_gpu_too_hot() {
        let mut hw = sample_rtx3070();
        hw.gpu_temp_celsius = 81;
        let offer = TaskOffer {
            task_id: 3,
            network_name: "Open".into(),
            tier: TrustTier::Open,
            model_name: "Llama-3.2-3B-Q4".into(),
            required_vram_mib: 3000,
            work_units: 50_000,
            lease_duration_secs: 3600,
            net_worker_reward_micro_usdt: 8_000_000,
            is_bounty: false,
        };

        let decision = evaluate_offer(&hw, &offer, &HitlPolicy::default());
        assert!(matches!(decision, PreflightDecision::Reject { .. }));
    }
}
