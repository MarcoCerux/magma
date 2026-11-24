//! Macchina a stati del cottimo atomico (metodologia Kaizen).
//!
//! In Rust gli `enum` possono portare dati diversi per ogni stato: questo impedisce a compile-time
//! di avere uno stato incoerente (es. un task `Open` con un `result_hash`, o `Submitted` senza `worker`).

use std::fmt;

/// Identificativo wallet / nodo (es. indirizzo EVM compatibile Tether WDK).
pub type Address = String;

/// Importo in micro-USDt (6 decimali: `10_000_000` = `10.000000 USDt`).
pub type MicroUsdt = u64;

/// Stato del cottimo atomico.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TaskStatus {
    /// Finanziato in escrow, in attesa che un worker idoneo lo prenda in carico.
    Open,
    /// Preso in carico in esclusiva da `worker` fino al timestamp `deadline_secs`.
    Claimed {
        worker: Address,
        deadline_secs: u64,
    },
    /// Completato e consegnato dal `worker` assegnato entro la deadline; attende verifica.
    Submitted {
        worker: Address,
        result_hash: String,
        submitted_at_secs: u64,
    },
    /// Verificato dal Trust Network e liquidato.
    Settled {
        worker: Address,
        result_hash: String,
    },
    /// Frode o violazione SLA provata: il Trust Network ha subito slashing.
    Slashed {
        reason: String,
    },
    /// Annullato mentre era ancora `Open`.
    Cancelled,
}

/// Unità di lavoro a cottimo.
#[derive(Debug, Clone)]
pub struct Task {
    pub id: u64,
    pub network_id: u64,
    pub requester: Address,
    pub spec_hash: String,
    pub reward_micro_usdt: MicroUsdt,
    pub lease_duration_secs: u64,
    pub is_bounty: bool,
    pub status: TaskStatus,
}

/// Errori espliciti di transizione (regole anti-spam e Kaizen).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TaskError {
    NotOpen,
    NotClaimed,
    NotSubmitted,
    WorkerNotApproved,
    /// Qualcuno ha provato a consegnare lavoro NON richiesto/non assegnato a lui.
    UnsolicitedWork {
        expected: Address,
        got: Address,
    },
    /// Il worker ha superato la deadline: 0 remunerazione.
    LeaseExpired {
        deadline_secs: u64,
        now_secs: u64,
    },
    LeaseStillActive,
    EmptyResultHash,
}

impl fmt::Display for TaskError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TaskError::NotOpen => write!(f, "Il task non è in stato Open"),
            TaskError::NotClaimed => write!(f, "Il task non è in stato Claimed"),
            TaskError::NotSubmitted => write!(f, "Il task non è in stato Submitted"),
            TaskError::WorkerNotApproved => write!(f, "Worker non autorizzato per questo Trust Network"),
            TaskError::UnsolicitedWork { expected, got } => write!(
                f,
                "Lavoro non richiesto rifiutato: assegnato a {expected}, consegnato da {got}"
            ),
            TaskError::LeaseExpired {
                deadline_secs,
                now_secs,
            } => write!(
                f,
                "Deadline scaduta (limite: {deadline_secs}, ora: {now_secs}): 0 remunerazione"
            ),
            TaskError::LeaseStillActive => write!(f, "Il lease è ancora attivo"),
            TaskError::EmptyResultHash => write!(f, "Hash del risultato vuoto"),
        }
    }
}

impl std::error::Error for TaskError {}

impl Task {
    pub fn new(
        id: u64,
        network_id: u64,
        requester: impl Into<String>,
        spec_hash: impl Into<String>,
        reward_micro_usdt: MicroUsdt,
        lease_duration_secs: u64,
        is_bounty: bool,
    ) -> Self {
        Self {
            id,
            network_id,
            requester: requester.into(),
            spec_hash: spec_hash.into(),
            reward_micro_usdt,
            lease_duration_secs,
            is_bounty,
            status: TaskStatus::Open,
        }
    }

    /// Il worker prende formalmente in carico il cottimo.
    pub fn claim(
        &mut self,
        worker: impl Into<String>,
        worker_approved: bool,
        now_secs: u64,
    ) -> Result<u64, TaskError> {
        if !matches!(self.status, TaskStatus::Open) {
            return Err(TaskError::NotOpen);
        }
        if !worker_approved {
            return Err(TaskError::WorkerNotApproved);
        }
        let deadline_secs = now_secs + self.lease_duration_secs;
        self.status = TaskStatus::Claimed {
            worker: worker.into(),
            deadline_secs,
        };
        Ok(deadline_secs)
    }

    /// Consegna del risultato: accettata SOLO dal worker assegnato e SOLO entro la deadline.
    pub fn submit(
        &mut self,
        caller: &str,
        result_hash: impl Into<String>,
        now_secs: u64,
    ) -> Result<(), TaskError> {
        let result_hash = result_hash.into();
        if result_hash.trim().is_empty() {
            return Err(TaskError::EmptyResultHash);
        }

        match &self.status {
            TaskStatus::Claimed {
                worker,
                deadline_secs,
            } => {
                if worker != caller {
                    return Err(TaskError::UnsolicitedWork {
                        expected: worker.clone(),
                        got: caller.to_string(),
                    });
                }
                if now_secs > *deadline_secs {
                    return Err(TaskError::LeaseExpired {
                        deadline_secs: *deadline_secs,
                        now_secs,
                    });
                }
                self.status = TaskStatus::Submitted {
                    worker: worker.clone(),
                    result_hash,
                    submitted_at_secs: now_secs,
                };
                Ok(())
            }
            _ => Err(TaskError::NotClaimed),
        }
    }

    /// Se il worker non conclude entro la deadline, il task torna `Open` (0 payout al worker).
    pub fn reclaim_if_expired(&mut self, now_secs: u64) -> Result<Address, TaskError> {
        match &self.status {
            TaskStatus::Claimed {
                worker,
                deadline_secs,
            } => {
                if now_secs <= *deadline_secs {
                    return Err(TaskError::LeaseStillActive);
                }
                let failed_worker = worker.clone();
                self.status = TaskStatus::Open;
                Ok(failed_worker)
            }
            _ => Err(TaskError::NotClaimed),
        }
    }

    /// Il Trust Network verifica e chiude il cottimo.
    pub fn settle(&mut self) -> Result<Address, TaskError> {
        match &self.status {
            TaskStatus::Submitted {
                worker,
                result_hash,
                ..
            } => {
                let paid_worker = worker.clone();
                self.status = TaskStatus::Settled {
                    worker: worker.clone(),
                    result_hash: result_hash.clone(),
                };
                Ok(paid_worker)
            }
            _ => Err(TaskError::NotSubmitted),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kaizen_happy_path_claim_submit_settle() {
        let mut task = Task::new(1, 1, "0xClient", "sha256:spec", 10_000_000, 1800, false);
        let deadline = task.claim("0xWorkerA", true, 1000).unwrap();
        assert_eq!(deadline, 2800);

        task.submit("0xWorkerA", "sha256:result", 2200).unwrap();
        let paid = task.settle().unwrap();
        assert_eq!(paid, "0xWorkerA");
        assert!(matches!(task.status, TaskStatus::Settled { .. }));
    }

    #[test]
    fn rejects_unsolicited_work_from_other_node() {
        let mut task = Task::new(2, 1, "0xClient", "sha256:spec", 10_000_000, 1800, false);
        task.claim("0xWorkerA", true, 1000).unwrap();

        let err = task.submit("0xIntruder", "sha256:fake", 1500).unwrap_err();
        assert_eq!(
            err,
            TaskError::UnsolicitedWork {
                expected: "0xWorkerA".into(),
                got: "0xIntruder".into(),
            }
        );
    }

    #[test]
    fn expired_lease_pays_zero_and_reopens_task() {
        let mut task = Task::new(3, 1, "0xClient", "sha256:spec", 10_000_000, 1800, false);
        task.claim("0xSlowWorker", true, 1000).unwrap();

        let err = task.submit("0xSlowWorker", "sha256:late", 2801).unwrap_err();
        assert!(matches!(err, TaskError::LeaseExpired { .. }));

        let failed = task.reclaim_if_expired(2801).unwrap();
        assert_eq!(failed, "0xSlowWorker");
        assert_eq!(task.status, TaskStatus::Open);
    }
}
