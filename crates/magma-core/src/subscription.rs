//! Modello Subscription flessibile per la specializzazione dei Trust Network.
//!
//! Ogni Trust Network Owner può definire piani su misura (es. 10 USDt/mese per Chat & Coding
//! oppure 250 USDt/mese esclusivamente per Batch pesanti e Fine-Tuning LoRA), basati su
//! Compute Units (CU) con consumo pesato per tipo di attività + Top-up a consumo.

use std::fmt;

use crate::models::{calculate_weighted_cu, ModelClass};
use crate::task::{Address, MicroUsdt};
use crate::tokenomics::MICRO_USDT_PER_UNIT;

/// Tipologie di workload AI supportate da Magma + QVAC (mappate 1:1 alla bitmask Solidity).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u16)]
pub enum WorkloadKind {
    InteractiveChat = 1 << 0, // bit 0 (1)
    CodingAgent = 1 << 1,     // bit 1 (2)
    BatchInference = 1 << 2,  // bit 2 (4)
    LoraTraining = 1 << 3,    // bit 3 (8)
    Multimodal = 1 << 4,      // bit 4 (16)
}

impl WorkloadKind {
    /// Moltiplicatore di peso base in Compute Units (es. il coding/training pesa più della chat).
    pub fn default_cu_weight(self) -> u64 {
        match self {
            WorkloadKind::InteractiveChat => 1,
            WorkloadKind::CodingAgent => 5,
            WorkloadKind::BatchInference => 4,
            WorkloadKind::LoraTraining => 20,
            WorkloadKind::Multimodal => 10,
        }
    }
}

/// Bitmask che descrive quali workload un piano di abbonamento accetta.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkloadMask(pub u16);

impl WorkloadMask {
    pub fn from_kinds(kinds: &[WorkloadKind]) -> Self {
        let mut bits = 0u16;
        for &k in kinds {
            bits |= k as u16;
        }
        Self(bits)
    }

    pub fn allows(self, kind: WorkloadKind) -> bool {
        (self.0 & (kind as u16)) != 0
    }
}

/// Piano di abbonamento definito liberamente dal Trust Network Owner.
#[derive(Debug, Clone)]
pub struct SubscriptionPlan {
    pub plan_id: u64,
    pub network_id: u64,
    pub name: String,
    pub price_micro_usdt: MicroUsdt,
    pub billing_period_secs: u64,
    /// Quota di Compute Units (CU) inclusa nel periodo (es. 10_000 CU).
    pub included_compute_units: u64,
    /// Prezzo per 1.000 CU extra a consumo (`0` = top-up disabilitato, solo upgrade di piano).
    pub top_up_micro_usdt_per_1k_cu: MicroUsdt,
    /// Workload consentiti (es. una rete Heavy può disabilitare `InteractiveChat`).
    pub allowed_workloads: WorkloadMask,
    /// Dimensione minima della singola richiesta in CU (filtra micro-richieste sulle reti massive).
    pub min_job_cu: u64,
    /// Classe di modello massima sbloccata dal piano (es. Starter -> LaptopGpu, Heavy -> ClusterSharded).
    pub max_model_class: ModelClass,
    pub priority_tier: u8,
    pub active: bool,
}

impl SubscriptionPlan {
    /// Esempio 1: Piano Consumer stile Antigravity/Chat+Code da 10 USDt/mese (modelli Class S & M).
    /// Calibrazione Opzione 1A (`KZ-021a`): 200k CU incluse ($0.05/1k CU), top-up $0.06/1k CU.
    pub fn example_consumer_starter(plan_id: u64, network_id: u64) -> Self {
        Self {
            plan_id,
            network_id,
            name: "Starter Chat & Code (10 USDt/mese)".into(),
            price_micro_usdt: 10 * MICRO_USDT_PER_UNIT,
            billing_period_secs: 30 * 24 * 3600,
            included_compute_units: 200_000, // $0.05 / 1.000 CU incluse
            top_up_micro_usdt_per_1k_cu: 60_000, // $0.06 / 1.000 CU extra
            allowed_workloads: WorkloadMask::from_kinds(&[
                WorkloadKind::InteractiveChat,
                WorkloadKind::CodingAgent,
            ]),
            min_job_cu: 1,
            max_model_class: ModelClass::LaptopGpu,
            priority_tier: 1,
            active: true,
        }
    }

    /// Esempio 2: Piano Heavy Specializzato (niente chat, fino a modelli Cluster/Workstation).
    /// Calibrazione Opzione 1A (`KZ-021a`): 6.25M CU incluse ($0.04/1k CU), top-up $0.045/1k CU.
    pub fn example_heavy_forge(plan_id: u64, network_id: u64) -> Self {
        Self {
            plan_id,
            network_id,
            name: "Heavy Forge Batch & LoRA (250 USDt/mese)".into(),
            price_micro_usdt: 250 * MICRO_USDT_PER_UNIT,
            billing_period_secs: 30 * 24 * 3600,
            included_compute_units: 6_250_000, // $0.04 / 1.000 CU incluse
            top_up_micro_usdt_per_1k_cu: 45_000, // $0.045 / 1.000 CU extra (sconto volume)
            allowed_workloads: WorkloadMask::from_kinds(&[
                WorkloadKind::BatchInference,
                WorkloadKind::LoraTraining,
                WorkloadKind::Multimodal,
            ]),
            min_job_cu: 5_000, // Rifiuta richieste troppo piccole
            max_model_class: ModelClass::ClusterSharded,
            priority_tier: 3,
            active: true,
        }
    }

    /// Calcola il costo in micro-USDt di un top-up di `extra_cu` (arrotondato per eccesso a 1 micro-USDt).
    pub fn quote_top_up(&self, extra_cu: u64) -> Result<MicroUsdt, SubscriptionError> {
        if self.top_up_micro_usdt_per_1k_cu == 0 {
            return Err(SubscriptionError::TopUpNotAllowed);
        }
        if extra_cu == 0 {
            return Err(SubscriptionError::ZeroComputeUnits);
        }
        let cost = (extra_cu as u128 * self.top_up_micro_usdt_per_1k_cu as u128).div_ceil(1_000);
        Ok(cost as MicroUsdt)
    }
}

/// Abbonamento attivo di un utente su uno specifico piano di un Trust Network.
#[derive(Debug, Clone)]
pub struct UserSubscription {
    pub subscription_id: u64,
    pub subscriber: Address,
    pub plan: SubscriptionPlan,
    pub started_at_secs: u64,
    pub expires_at_secs: u64,
    pub remaining_included_cu: u64,
    pub remaining_top_up_cu: u64,
    pub total_consumed_cu: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SubscriptionError {
    Expired,
    WorkloadNotAllowed { kind: WorkloadKind },
    ModelClassNotIncluded { requested: ModelClass, max_allowed: ModelClass },
    BelowMinimumJobSize { min_cu: u64, requested_cu: u64 },
    InsufficientCredits { available_cu: u64, required_cu: u64 },
    TopUpNotAllowed,
    ZeroComputeUnits,
}

impl fmt::Display for SubscriptionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SubscriptionError::Expired => write!(f, "Abbonamento scaduto"),
            SubscriptionError::WorkloadNotAllowed { kind } => {
                write!(f, "Workload {kind:?} non consentito su questo Trust Network/Piano")
            }
            SubscriptionError::ModelClassNotIncluded {
                requested,
                max_allowed,
            } => write!(
                f,
                "Modello {requested:?} non incluso nel piano (massimo consentito: {max_allowed:?})"
            ),
            SubscriptionError::BelowMinimumJobSize {
                min_cu,
                requested_cu,
            } => write!(
                f,
                "Richiesta troppo piccola per questo network ({requested_cu} CU < minimo {min_cu} CU)"
            ),
            SubscriptionError::InsufficientCredits {
                available_cu,
                required_cu,
            } => write!(
                f,
                "Compute Units insufficienti ({available_cu} CU disponibili, {required_cu} CU richieste): fai top-up"
            ),
            SubscriptionError::TopUpNotAllowed => {
                write!(f, "Top-up non abilitato su questo piano: serve upgrade")
            }
            SubscriptionError::ZeroComputeUnits => write!(f, "Compute Units richieste pari a zero"),
        }
    }
}

impl std::error::Error for SubscriptionError {}

impl UserSubscription {
    pub fn activate(
        subscription_id: u64,
        subscriber: impl Into<String>,
        plan: SubscriptionPlan,
        now_secs: u64,
    ) -> Self {
        let expires_at_secs = now_secs + plan.billing_period_secs;
        let remaining_included_cu = plan.included_compute_units;
        Self {
            subscription_id,
            subscriber: subscriber.into(),
            plan,
            started_at_secs: now_secs,
            expires_at_secs,
            remaining_included_cu,
            remaining_top_up_cu: 0,
            total_consumed_cu: 0,
        }
    }

    pub fn total_available_cu(&self) -> u64 {
        self.remaining_included_cu
            .saturating_add(self.remaining_top_up_cu)
    }

    /// Aggiunge crediti extra a consumo (dopo pagamento on-chain `topUpSubscription`).
    pub fn apply_top_up(&mut self, extra_cu: u64) -> Result<MicroUsdt, SubscriptionError> {
        let cost = self.plan.quote_top_up(extra_cu)?;
        self.remaining_top_up_cu = self.remaining_top_up_cu.saturating_add(extra_cu);
        Ok(cost)
    }

    /// Scala le Compute Units per una richiesta usando la classe di default `EdgeFast` (1x).
    pub fn consume(
        &mut self,
        kind: WorkloadKind,
        raw_units: u64,
        now_secs: u64,
    ) -> Result<u64, SubscriptionError> {
        self.consume_for_model(kind, ModelClass::EdgeFast, raw_units, now_secs)
    }

    /// Scala le Compute Units tenendo conto sia del tipo di workload sia della Classe di Modello scelta
    /// (es. `QWEN3_8B` costa 4x rispetto a `QWEN3_600M`).
    pub fn consume_for_model(
        &mut self,
        kind: WorkloadKind,
        model_class: ModelClass,
        raw_units: u64,
        now_secs: u64,
    ) -> Result<u64, SubscriptionError> {
        if now_secs > self.expires_at_secs {
            return Err(SubscriptionError::Expired);
        }
        if !self.plan.allowed_workloads.allows(kind) {
            return Err(SubscriptionError::WorkloadNotAllowed { kind });
        }
        if model_class > self.plan.max_model_class {
            return Err(SubscriptionError::ModelClassNotIncluded {
                requested: model_class,
                max_allowed: self.plan.max_model_class,
            });
        }

        let weighted_cu = calculate_weighted_cu(raw_units, kind, model_class);
        if weighted_cu == 0 {
            return Err(SubscriptionError::ZeroComputeUnits);
        }
        if weighted_cu < self.plan.min_job_cu {
            return Err(SubscriptionError::BelowMinimumJobSize {
                min_cu: self.plan.min_job_cu,
                requested_cu: weighted_cu,
            });
        }

        let available = self.total_available_cu();
        if available < weighted_cu {
            return Err(SubscriptionError::InsufficientCredits {
                available_cu: available,
                required_cu: weighted_cu,
            });
        }

        // Consuma prima la quota inclusa del mese (quella soggetta a scadenza/breakage)
        if self.remaining_included_cu >= weighted_cu {
            self.remaining_included_cu -= weighted_cu;
        } else {
            let overflow = weighted_cu - self.remaining_included_cu;
            self.remaining_included_cu = 0;
            self.remaining_top_up_cu -= overflow;
        }

        self.total_consumed_cu += weighted_cu;
        Ok(weighted_cu)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn consumer_plan_weights_chat_vs_coding_and_supports_top_up() {
        let plan = SubscriptionPlan::example_consumer_starter(1, 1);
        assert_eq!(plan.price_micro_usdt, 10_000_000);
        assert_eq!(plan.included_compute_units, 200_000);
        assert_eq!(plan.top_up_micro_usdt_per_1k_cu, 60_000);

        // Verifica coerenza tariffaria Opzione 1A ($0.05 / 1k CU inclusi):
        // 1M token = 1_000 unità base (1k tok/unità) * cu_multiplier per classe
        let included_micro_usdt_per_1k_cu =
            plan.price_micro_usdt / (plan.included_compute_units / 1_000);
        assert_eq!(included_micro_usdt_per_1k_cu, 50_000); // $0.05 / 1k CU
        let cost_per_1m_tokens = |class: ModelClass| -> MicroUsdt {
            let cu_for_1m = calculate_weighted_cu(1_000, WorkloadKind::InteractiveChat, class);
            (cu_for_1m * included_micro_usdt_per_1k_cu) / 1_000
        };
        assert_eq!(cost_per_1m_tokens(ModelClass::EdgeFast), 50_000); // $0.05 / 1M Class S
        assert_eq!(cost_per_1m_tokens(ModelClass::LaptopGpu), 200_000); // $0.20 / 1M Class M
        assert_eq!(cost_per_1m_tokens(ModelClass::Workstation), 600_000); // $0.60 / 1M Class L
        assert_eq!(cost_per_1m_tokens(ModelClass::ClusterSharded), 1_500_000); // $1.50 / 1M Class XL

        let mut sub = UserSubscription::activate(10, "0xAlice", plan, 1_000);

        // Chat leggera: 20 unità * peso 1 = 20 CU
        let chat_cu = sub.consume(WorkloadKind::InteractiveChat, 20, 1_100).unwrap();
        assert_eq!(chat_cu, 20);

        // Coding agent pesante: 500 unità * peso 5 = 2_500 CU
        let code_cu = sub.consume(WorkloadKind::CodingAgent, 500, 1_200).unwrap();
        assert_eq!(code_cu, 2_500);
        assert_eq!(sub.remaining_included_cu, 197_480);

        // Prova richiesta più grande dei crediti rimasti (40_000 * 5 = 200_000 CU > 197_480 CU) -> errore
        let err = sub.consume(WorkloadKind::CodingAgent, 40_000, 1_300).unwrap_err();
        assert!(matches!(err, SubscriptionError::InsufficientCredits { .. }));

        // Top-up di 50.000 CU extra -> costa 3.00 USDt ($0.06 / 1k CU)
        let top_up_cost = sub.apply_top_up(50_000).unwrap();
        assert_eq!(top_up_cost, 3_000_000);

        // Ora la richiesta da 200.000 CU passa consumando 197.480 inclusi + 2.520 top-up
        sub.consume(WorkloadKind::CodingAgent, 40_000, 1_400).unwrap();
        assert_eq!(sub.remaining_included_cu, 0);
        assert_eq!(sub.remaining_top_up_cu, 47_480);
    }

    #[test]
    fn heavy_specialized_network_rejects_chat_and_tiny_jobs() {
        let heavy = SubscriptionPlan::example_heavy_forge(2, 2);
        assert_eq!(heavy.price_micro_usdt, 250_000_000);
        assert_eq!(heavy.included_compute_units, 6_250_000);
        assert_eq!(heavy.top_up_micro_usdt_per_1k_cu, 45_000);
        assert_eq!(
            heavy.price_micro_usdt / (heavy.included_compute_units / 1_000),
            40_000 // $0.04 / 1k CU incluse
        );
        assert_eq!(heavy.quote_top_up(100_000).unwrap(), 4_500_000); // $4.50 a $0.045 / 1k CU

        let mut sub = UserSubscription::activate(11, "0xEnterprise", heavy, 1_000);

        // La rete Heavy rifiuta le chat interattive
        let err_chat = sub.consume(WorkloadKind::InteractiveChat, 100, 1_100).unwrap_err();
        assert_eq!(
            err_chat,
            SubscriptionError::WorkloadNotAllowed {
                kind: WorkloadKind::InteractiveChat
            }
        );

        // Rifiuta anche batch troppo piccoli (< 5_000 CU)
        let err_small = sub.consume(WorkloadKind::BatchInference, 100, 1_200).unwrap_err();
        assert!(matches!(
            err_small,
            SubscriptionError::BelowMinimumJobSize {
                min_cu: 5_000,
                requested_cu: 400
            }
        ));

        // Accetta un vero job LoRA (500 unità * peso 20 = 10_000 CU)
        let lora_cu = sub.consume(WorkloadKind::LoraTraining, 500, 1_300).unwrap();
        assert_eq!(lora_cu, 10_000);
        assert_eq!(sub.remaining_included_cu, 6_240_000);
    }
}
