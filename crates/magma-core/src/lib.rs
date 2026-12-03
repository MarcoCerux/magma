//! `magma-core`: tipi di dominio e regole deterministiche del protocollo Magma (`magma.crypto`).
//!
//! Questo crate non fa I/O di rete né legge direttamente l'hardware: contiene solo logica pura,
//! facile da testare e identica nelle regole allo smart contract `MagmaComputeEscrow.sol`.

pub mod freemium;
pub mod models;
pub mod net_http;
pub mod p2p;
pub mod policy;
pub mod subscription;
pub mod task;
pub mod tokenomics;
pub mod updater;
