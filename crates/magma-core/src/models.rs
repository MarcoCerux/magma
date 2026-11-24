//! Catalogo Classi di Modello, Pricing multi-tier (stile Carbon vs Neon) e
//! Auto-Discovery del "Passaporto Hardware" (`CapabilityProfile`) che il Worker Rust
//! annuncia dinamicamente al Trust Network.

use crate::policy::HardwareSnapshot;
use crate::subscription::WorkloadKind;

/// Classi di potenza/taglia dei modelli AI supportati da Magma + Tether QVAC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum ModelClass {
    /// Class S: Edge / Laptop base / Mobile (2–4 GB VRAM) — 1x CU
    EdgeFast = 0,
    /// Class M: Gaming Laptop / PC GPU 8–12 GB VRAM (es. RTX 3070) — 4x CU
    LaptopGpu = 1,
    /// Class L: Workstation 24–48 GB VRAM (es. RTX 4090/5090, Mac Studio) — 12x CU
    Workstation = 2,
    /// Class XL: Cluster / Sharded P2P 128+ GB — 30x CU
    ClusterSharded = 3,
}

impl ModelClass {
    pub fn cu_multiplier(self) -> u64 {
        match self {
            ModelClass::EdgeFast => 1,
            ModelClass::LaptopGpu => 4,
            ModelClass::Workstation => 12,
            ModelClass::ClusterSharded => 30,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ModelClass::EdgeFast => "Class S (Edge/Fast - 1x CU)",
            ModelClass::LaptopGpu => "Class M (Laptop GPU - 4x CU)",
            ModelClass::Workstation => "Class L (Workstation - 12x CU)",
            ModelClass::ClusterSharded => "Class XL (Cluster/Sharded - 30x CU)",
        }
    }
}

/// Specifica di un modello nel registry ufficiale Tether QVAC.
#[derive(Debug, Clone)]
pub struct ModelSpec {
    pub id: &'static str,
    pub class: ModelClass,
    pub min_vram_mib: u64,
    pub recommended_for: &'static str,
}

/// Catalogo di riferimento dei modelli reali presenti in `@qvac/sdk` v0.24.0.
pub fn builtin_qvac_catalog() -> Vec<ModelSpec> {
    vec![
        ModelSpec {
            id: "QWEN3_600M_INST_Q4",
            class: ModelClass::EdgeFast,
            min_vram_mib: 900,
            recommended_for: "Chat ultra-veloce, routing, test leggeri",
        },
        ModelSpec {
            id: "LLAMA_3_2_1B_INST_Q4_0",
            class: ModelClass::EdgeFast,
            min_vram_mib: 1_400,
            recommended_for: "Chat leggera, tool calling veloce",
        },
        ModelSpec {
            id: "GEMMA4_4B_MULTIMODAL_Q4_K_M",
            class: ModelClass::LaptopGpu,
            min_vram_mib: 3_400,
            recommended_for: "Multimodale, chat di qualità, RAG locale",
        },
        ModelSpec {
            id: "QWEN3_8B_INST_Q4_K_M",
            class: ModelClass::LaptopGpu,
            min_vram_mib: 5_400,
            recommended_for: "Coding Rust/Solidity, agenti autonomi, ragionamento",
        },
        ModelSpec {
            id: "QWEN3_6_35B_A3B_MULTIMODAL_Q4_K_M",
            class: ModelClass::Workstation,
            min_vram_mib: 20_000,
            recommended_for: "Coding avanzato MoE, fine-tuning LoRA, analisi pesante",
        },
        ModelSpec {
            id: "GEMMA4_31B_MULTIMODAL_Q4_K_M",
            class: ModelClass::Workstation,
            min_vram_mib: 21_000,
            recommended_for: "Ragionamento avanzato multimodale su Workstation",
        },
        ModelSpec {
            id: "DEEPSEEK_V4_304B_INST_UD_IQ2_M_SHARD",
            class: ModelClass::ClusterSharded,
            min_vram_mib: 110_000,
            recommended_for: "Ragionamento frontier, ricerca e batch enterprise",
        },
    ]
}

/// Calcola il peso in Compute Units combinando Workload + Classe del Modello.
/// Es.: 100 token di `CodingAgent` (5x) su `QWEN3_8B` (Class M, 4x) = `2.000 CU`.
pub fn calculate_weighted_cu(raw_tokens: u64, workload: WorkloadKind, class: ModelClass) -> u64 {
    raw_tokens
        .saturating_mul(workload.default_cu_weight())
        .saturating_mul(class.cu_multiplier())
}

/// "Passaporto Hardware" auto-generato dal demone Rust e inviato come feedback/heartbeat
/// al Trust Network per routing intelligente senza configurazione manuale.
#[derive(Debug, Clone)]
pub struct CapabilityProfile {
    pub gpu_name: String,
    pub vram_total_mib: u64,
    pub vram_free_mib: u64,
    pub gpu_temp_celsius: u32,
    pub thermal_headroom_celsius: i32,
    pub on_ac_power: bool,
    pub measured_tok_per_sec: f64,
    pub max_supported_class: Option<ModelClass>,
    pub eligible_models: Vec<String>,
    pub excluded_models: Vec<String>,
}

impl CapabilityProfile {
    /// Analizza automaticamente l'hardware locale e determina quali classi/modelli QVAC
    /// questa macchina può eseguire in sicurezza (con margine VRAM 15% e check termico).
    pub fn discover_from_hardware(
        hw: &HardwareSnapshot,
        max_safe_temp_celsius: u32,
        catalog: &[ModelSpec],
    ) -> Self {
        let thermal_headroom_celsius = max_safe_temp_celsius as i32 - hw.gpu_temp_celsius as i32;
        let thermally_ready = thermal_headroom_celsius >= 0 && hw.on_ac_power;

        let mut eligible_models = Vec::new();
        let mut excluded_models = Vec::new();
        let mut max_supported_class: Option<ModelClass> = None;

        for model in catalog {
            let required_with_margin = (model.min_vram_mib as f64 * 1.15).ceil() as u64;
            if thermally_ready && hw.vram_free_mib >= required_with_margin {
                eligible_models.push(model.id.to_string());
                max_supported_class = match max_supported_class {
                    Some(prev) if prev >= model.class => Some(prev),
                    _ => Some(model.class),
                };
            } else {
                excluded_models.push(format!(
                    "{} (richiede {} MiB VRAM)",
                    model.id, required_with_margin
                ));
            }
        }

        Self {
            gpu_name: hw.gpu_name.clone(),
            vram_total_mib: hw.vram_total_mib,
            vram_free_mib: hw.vram_free_mib,
            gpu_temp_celsius: hw.gpu_temp_celsius,
            thermal_headroom_celsius,
            on_ac_power: hw.on_ac_power,
            measured_tok_per_sec: hw.local_throughput_units_per_sec,
            max_supported_class,
            eligible_models,
            excluded_models,
        }
    }

    /// Serializza un payload JSON compatto di heartbeat/feedback verso il Trust Network.
    pub fn to_network_feedback_json(&self, worker_address: &str) -> String {
        self.to_network_feedback_json_with_endpoint(worker_address, "")
    }

    /// Serializza il Passaporto Hardware includendo l'endpoint HTTP del Worker daemon (es. `http://127.0.0.1:7800`).
    pub fn to_network_feedback_json_with_endpoint(
        &self,
        worker_address: &str,
        endpoint: &str,
    ) -> String {
        let class_str = self
            .max_supported_class
            .map(|c| format!("{c:?}"))
            .unwrap_or_else(|| "None".into());
        let models_json = self
            .eligible_models
            .iter()
            .map(|m| format!("\"{m}\""))
            .collect::<Vec<_>>()
            .join(", ");

        format!(
            "{{\"worker\":\"{worker_address}\",\"endpoint\":\"{endpoint}\",\"gpu\":\"{}\",\"vram_free_mib\":{},\"temp_c\":{},\"ac_power\":{},\"max_class\":\"{class_str}\",\"tok_per_sec\":{:.1},\"eligible_models\":[{models_json}]}}",
            self.gpu_name,
            self.vram_free_mib,
            self.gpu_temp_celsius,
            self.on_ac_power,
            self.measured_tok_per_sec
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rtx_3070_idle() -> HardwareSnapshot {
        HardwareSnapshot {
            gpu_name: "NVIDIA GeForce RTX 3070 Laptop GPU".into(),
            vram_total_mib: 8192,
            vram_free_mib: 7500,
            gpu_temp_celsius: 56,
            gpu_utilization_pct: 2,
            on_ac_power: true,
            local_throughput_units_per_sec: 48.0,
        }
    }

    #[test]
    fn rtx3070_auto_classifies_as_laptop_gpu_and_excludes_workstation_models() {
        let catalog = builtin_qvac_catalog();
        let profile = CapabilityProfile::discover_from_hardware(&rtx_3070_idle(), 74, &catalog);

        assert_eq!(profile.max_supported_class, Some(ModelClass::LaptopGpu));
        assert!(profile.eligible_models.contains(&"QWEN3_8B_INST_Q4_K_M".to_string()));
        assert!(profile.eligible_models.contains(&"GEMMA4_4B_MULTIMODAL_Q4_K_M".to_string()));
        assert!(!profile.eligible_models.contains(&"GEMMA4_31B_MULTIMODAL_Q4_K_M".to_string()));
        assert!(!profile.eligible_models.contains(&"DEEPSEEK_V4_304B_INST_UD_IQ2_M_SHARD".to_string()));
    }

    #[test]
    fn dynamically_downgrades_when_user_opens_a_game_eating_vram() {
        let catalog = builtin_qvac_catalog();
        let mut busy = rtx_3070_idle();
        busy.vram_free_mib = 2_000; // utente sta giocando: solo 2 GB liberi

        let profile = CapabilityProfile::discover_from_hardware(&busy, 74, &catalog);
        assert_eq!(profile.max_supported_class, Some(ModelClass::EdgeFast));
        assert!(profile.eligible_models.contains(&"QWEN3_600M_INST_Q4".to_string()));
        assert!(!profile.eligible_models.contains(&"QWEN3_8B_INST_Q4_K_M".to_string()));
    }

    #[test]
    fn pricing_scales_by_both_workload_and_model_class() {
        // 100 token Chat su Qwen3-600M (1x * 1x) = 100 CU
        assert_eq!(
            calculate_weighted_cu(100, WorkloadKind::InteractiveChat, ModelClass::EdgeFast),
            100
        );
        // 100 token Coding su Qwen3-8B (5x * 4x) = 2.000 CU
        assert_eq!(
            calculate_weighted_cu(100, WorkloadKind::CodingAgent, ModelClass::LaptopGpu),
            2_000
        );
        // 100 token Coding su DeepSeek 304B (5x * 30x) = 15.000 CU
        assert_eq!(
            calculate_weighted_cu(100, WorkloadKind::CodingAgent, ModelClass::ClusterSharded),
            15_000
        );
    }
}
