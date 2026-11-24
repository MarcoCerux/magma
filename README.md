# Magma (`magma.crypto`)

**Compute & Trust Layer for Tether QVAC + WDK** — scritto in **Rust** (nodi, telemetria, HITL, CLI) e **Solidity** (Escrow, Cottimo & USDt Staking).

## Pilastri del Protocollo

1. **Cottimo Atomico (Kaizen Pull & Completion):** un task viene remunerato **solo** se formalmente preso in carico (*claimed*), completato entro la deadline e verificato. Zero pagamento per lavoro parziale, abbandonato o non richiesto.
2. **Macro-unità Sostenibili:** job computazionali di durata significativa (es. 20–60 min: batch di inferenza, dataset sintetici, step di fine-tuning LoRA) compatibili con settlement diretto in USDt via EVM/WDK.
3. **Human-in-the-Loop (HITL) + Pre-flight Hardware/Termico:** prima di candidarsi a un cottimo, il demone Rust `magma-worker` verifica GPU, VRAM, temperatura, alimentazione e benchmark locale (es. `nvidia-smi` + QVAC Fabric). L'utente decide con consenso esplicito o policy automatiche (es. *"accetta automaticamente se durata stimata ≤ 30 min"*).
4. **Trust Network con Delegated Staking in USDt:** operatori H24 (*Trusted Advisors*) gestiscono reti selezionate a livelli di fiducia/privacy (`Open`, `Verified`, `Privacy/Audited`), garantite da **Self-Bond first-loss** dell'operatore e **Staking delegato in USDt** con *Real Yield* da fee reali (`80% Worker / 9% Operator / 8% Stakers / 3% Protocollo`).
5. **Ecosystem Bounty Vault (Useful Work Bootstrapping):** avvio a freddo tramite bounty utili reali (es. dataset QVAC Genesis, fine-tuning open-source, benchmark di readiness) con *auto-tapering* — zero interessi passivi su capitale fermo, 100% decentralizzazione delle macchine.

---

## Architettura del Repository (Cargo Workspace + Solidity)

```text
QVAC/ (Magma)
├── README.md
├── docs/
│   └── RFC-001-magma-protocol.md       # Specifica architetturale, tokenomics e design Rust
├── contracts/
│   └── MagmaComputeEscrow.sol          # Smart contract Escrow, Cottimo, Trust Staking & Bounty Vault
└── crates/                             # (Prossimo step: Cargo Workspace in Rust)
    ├── magma-core/                     # Tipi di dominio, macchina a stati, policy HITL, hashing
    ├── magma-telemetry/                # Pre-flight GPU/termico reale (nvidia-smi / NVML, AC power)
    ├── magma-qvac/                     # Adapter verso QVAC Fabric / @qvac/sdk local server
    ├── magma-ledger/                   # Client EVM (alloy) compatibile BIP-39 con Tether WDK
    ├── magma-worker/                   # Demone + CLI HITL per chi mette a disposizione la GPU
    └── magma-trust-node/               # Server H24 del Trusted Advisor (routing, vetting, verifica)
```

---

## Toolchain di Sviluppo (Windows)

- **Rust (`rustup` + `cargo`):** `winget install Rustlang.Rustup`
- **MSVC C++ Build Tools** (linker per Rust su Windows): `winget install Microsoft.VisualStudio.2022.BuildTools` (workload C++)
- **Git:** `winget install Git.Git`
- **Hardware locale rilevato:** `NVIDIA GeForce RTX 3070 Laptop GPU` (8 GB VRAM, `nvidia-smi` attivo).
