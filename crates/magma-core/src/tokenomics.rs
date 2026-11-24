//! Tokenomics Magma in micro-USDt (6 decimali) — allineata 1:1 con `MagmaComputeEscrow.sol`.
//!
//! Usiamo interi `u64` (micro-USDt) invece di `f64` per evitare errori di arrotondamento finanziario.

use crate::task::MicroUsdt;

pub const BPS_DENOMINATOR: u64 = 10_000;
pub const PROTOCOL_BPS: u16 = 300; // 3.00%
pub const MICRO_USDT_PER_UNIT: u64 = 1_000_000;

/// Livelli di fiducia e privacy dei Trust Network.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrustTier {
    Open,
    Verified,
    Privacy,
}

/// Configurazione delle percentuali di distribuzione (in basis points: 100 bps = 1%).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FeeSplitBps {
    pub worker_bps: u16,
    pub operator_bps: u16,
    pub staker_bps: u16,
    pub protocol_bps: u16,
}

impl FeeSplitBps {
    /// Preset standard per ogni Trust Tier.
    pub fn preset(tier: TrustTier) -> Self {
        match tier {
            TrustTier::Open => Self {
                worker_bps: 8_500,   // 85%
                operator_bps: 600,   //  6%
                staker_bps: 600,     //  6%
                protocol_bps: PROTOCOL_BPS, // 3%
            },
            TrustTier::Verified => Self {
                worker_bps: 8_000,   // 80%
                operator_bps: 900,   //  9%
                staker_bps: 800,     //  8%
                protocol_bps: PROTOCOL_BPS, // 3%
            },
            TrustTier::Privacy => Self {
                worker_bps: 7_500,   // 75%
                operator_bps: 1_200, // 12%
                staker_bps: 1_000,   // 10%
                protocol_bps: PROTOCOL_BPS, // 3%
            },
        }
    }

    pub fn is_valid(&self) -> bool {
        (self.worker_bps as u64)
            + (self.operator_bps as u64)
            + (self.staker_bps as u64)
            + (self.protocol_bps as u64)
            == BPS_DENOMINATOR
            && self.worker_bps >= 5_000
    }
}

/// Breakdown esatto della liquidazione di un cottimo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PayoutBreakdown {
    pub total: MicroUsdt,
    pub worker: MicroUsdt,
    pub operator_commission: MicroUsdt,
    pub operator_self_bond_yield: MicroUsdt,
    pub delegated_stakers_yield: MicroUsdt,
    pub protocol_and_gas: MicroUsdt,
}

impl PayoutBreakdown {
    /// Calcola lo split esatto dato il totale del cottimo e il rapporto tra self-bond e stake delegato.
    pub fn compute(
        total: MicroUsdt,
        split: FeeSplitBps,
        operator_self_bond: MicroUsdt,
        delegated_stake: MicroUsdt,
    ) -> Self {
        assert!(split.is_valid(), "FeeSplitBps non valido (deve sommare a 10000)");

        let worker = (total * split.worker_bps as u64) / BPS_DENOMINATOR;
        let operator_commission = (total * split.operator_bps as u64) / BPS_DENOMINATOR;
        let staker_total_yield = (total * split.staker_bps as u64) / BPS_DENOMINATOR;
        // Eventuale resto di 1 micro-USDt da arrotondamento viene assorbito dal protocollo
        let protocol_and_gas = total - worker - operator_commission - staker_total_yield;

        let total_stake = operator_self_bond.saturating_add(delegated_stake);
        let (operator_self_bond_yield, delegated_stakers_yield) = if total_stake > 0 && delegated_stake > 0 {
            let self_yield = (staker_total_yield * operator_self_bond) / total_stake;
            (self_yield, staker_total_yield - self_yield)
        } else {
            (staker_total_yield, 0)
        };

        Self {
            total,
            worker,
            operator_commission,
            operator_self_bond_yield,
            delegated_stakers_yield,
            protocol_and_gas,
        }
    }
}

/// Esito della cascata di slashing *First-Loss* (prima il self-bond dell'operatore, poi gli staker).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SlashingResult {
    pub self_bond_slashed: MicroUsdt,
    pub delegated_slashed: MicroUsdt,
    pub remaining_self_bond: MicroUsdt,
    pub remaining_delegated: MicroUsdt,
}

pub fn simulate_first_loss_slashing(
    self_bond: MicroUsdt,
    delegated_stake: MicroUsdt,
    damage: MicroUsdt,
) -> SlashingResult {
    let self_bond_slashed = damage.min(self_bond);
    let residual = damage - self_bond_slashed;
    let delegated_slashed = residual.min(delegated_stake);

    SlashingResult {
        self_bond_slashed,
        delegated_slashed,
        remaining_self_bond: self_bond - self_bond_slashed,
        remaining_delegated: delegated_stake - delegated_slashed,
    }
}

/// Calcola il valore pro-rata in micro-USDt di una sessione rispetto alla quota del Pass.
/// Esempio: Pass `10_000_000` (10 USDt) / `10_000 CU`, usate `100 CU` -> `100_000` (0.10 USDt).
pub fn pro_rata_subscription_reward(
    pass_price_micro_usdt: MicroUsdt,
    used_cu: u64,
    included_cu: u64,
) -> MicroUsdt {
    if included_cu == 0 || used_cu == 0 {
        return 0;
    }
    let capped_cu = used_cu.min(included_cu);
    ((pass_price_micro_usdt as u128 * capped_cu as u128) / included_cu as u128) as MicroUsdt
}

/// Ripartizione del Breakage mensile non speso (40% Bonus Worker / 30% Staker / 27% Operatore H24 / 3% Protocollo).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BreakageBreakdown {
    pub total_breakage: MicroUsdt,
    pub worker_loyalty_bonus: MicroUsdt,
    pub staker_boost: MicroUsdt,
    pub operator_stability: MicroUsdt,
    pub protocol_fee: MicroUsdt,
}

impl BreakageBreakdown {
    pub fn compute(breakage: MicroUsdt) -> Self {
        let worker_loyalty_bonus = (breakage * 4_000) / BPS_DENOMINATOR;
        let staker_boost = (breakage * 3_000) / BPS_DENOMINATOR;
        let operator_stability = (breakage * 2_700) / BPS_DENOMINATOR;
        let protocol_fee = breakage - worker_loyalty_bonus - staker_boost - operator_stability;
        Self {
            total_breakage: breakage,
            worker_loyalty_bonus,
            staker_boost,
            operator_stability,
            protocol_fee,
        }
    }
}

/// Formatta micro-USDt in stringa leggibile (es. `8_000_000` -> `"8.00 USDt"`).
pub fn format_usdt(micro: MicroUsdt) -> String {
    let whole = micro / MICRO_USDT_PER_UNIT;
    let cents = (micro % MICRO_USDT_PER_UNIT) / 10_000;
    format!("{whole}.{cents:02} USDt")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ten_usdt_verified_network_split_is_exact() {
        // 10.00 USDt = 10_000_000 micro-USDt
        // Network con 20k self-bond operatore + 80k staker delegati (20% / 80%)
        let b = PayoutBreakdown::compute(
            10_000_000,
            FeeSplitBps::preset(TrustTier::Verified),
            20_000 * MICRO_USDT_PER_UNIT,
            80_000 * MICRO_USDT_PER_UNIT,
        );

        assert_eq!(b.worker, 8_000_000);                // 8.00 USDt (80%)
        assert_eq!(b.operator_commission, 900_000);     // 0.90 USDt ( 9%)
        assert_eq!(b.operator_self_bond_yield, 160_000);// 0.16 USDt (20% dell'8% = 1.6%)
        assert_eq!(b.delegated_stakers_yield, 640_000); // 0.64 USDt (80% dell'8% = 6.4%)
        assert_eq!(b.protocol_and_gas, 300_000);        // 0.30 USDt ( 3%)
        assert_eq!(
            b.worker
                + b.operator_commission
                + b.operator_self_bond_yield
                + b.delegated_stakers_yield
                + b.protocol_and_gas,
            10_000_000
        );
    }

    #[test]
    fn first_loss_slashing_hits_operator_before_stakers() {
        let r1 = simulate_first_loss_slashing(20_000, 80_000, 15_000);
        assert_eq!(r1.self_bond_slashed, 15_000);
        assert_eq!(r1.delegated_slashed, 0);

        let r2 = simulate_first_loss_slashing(20_000, 80_000, 25_000);
        assert_eq!(r2.self_bond_slashed, 20_000);
        assert_eq!(r2.delegated_slashed, 5_000);
    }

    #[test]
    fn pro_rata_cu_and_epoch_breakage_are_exact() {
        // 100 CU su 10.000 CU di un Pass da 10.00 USDt = 0.10 USDt (100_000 micro-USDt)
        let used = pro_rata_subscription_reward(10_000_000, 100, 10_000);
        assert_eq!(used, 100_000);

        // Restanti 9.90 USDt di breakage a fine mese -> 40% / 30% / 27% / 3%
        let brk = BreakageBreakdown::compute(10_000_000 - used);
        assert_eq!(brk.worker_loyalty_bonus, 3_960_000); // 3.96 USDt
        assert_eq!(brk.staker_boost, 2_970_000);         // 2.97 USDt
        assert_eq!(brk.operator_stability, 2_673_000);   // 2.673 USDt
        assert_eq!(brk.protocol_fee, 297_000);           // 0.297 USDt
        assert_eq!(
            brk.worker_loyalty_bonus + brk.staker_boost + brk.operator_stability + brk.protocol_fee,
            9_900_000
        );
    }
}
