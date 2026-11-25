# LIVING ROADMAP — Magma (`magma.crypto`)
*Ultimo aggiornamento: 2026-11-25 | Versione Core: `v0.2.3-gasless` | Metodologia: Outcome-Driven PM & Toyota Kaizen PDCA*

---

## North Star Metric (NSM) — ✅ Approvata dal Founder (`2026-11-24`)
- **Metrica Principale:** **Compute Units (CU) verificate & liquidate on-chain a settimana** (*Weekly Settled Verified CU*) eseguite da Worker indipendenti con SLA rispettato, **0% Model-Downgrade** e distribuzione fee reale (`80% Worker / 9% Operator / 8% Stakers / 3% Protocollo`) in USDt.
- **Metriche di Guardrail (Qualità & Economia):**
  - *Task Completion & Verification Rate:* $\ge 98\%$ dei cottimi presi in carico (*claimed*) chiusi entro la deadline senza slashing.
  - *Thermal & Hardware Safety Compliance:* $100\%$ di rispetto soglie pre-flight (`VRAM libera >= 1.15x`, `T_GPU <= 78°C`, blocco Anti-Model-Downgrade attivo).
  - *Zero-ETH Onboarding & Regression Pass Rate:* `0 ETH` richiesti agli utenti finali (Paymaster USDt/sponsored su L2 EVM `ERC-4337`) e $100\%$ suite QA (`20 Rust + 8 Foundry + Node syntax + 166/166 i18n`, `11/11` check) verde prima di ogni rilascio.
- **Target Progressivi:**
  - **Baseline MVP (`v0.1.1` — Locale Anvil, Stabilizzata ✅):** `10.000 CU/settimana` su singolo nodo RTX 3070 (`internal-staging`), 100% flusso E2E QVAC + Escrow verificato, 0 segreti hardcoded.
  - **Target Beta Testnet (`v0.2.3-gasless` → `v0.3.0-p2p` — Sepolia, 4 Superfici & Gasless Ready ✅, Multi-Worker P2P in Avvio):** `>= 250.000 CU/settimana` su Testnet EVM pubblica (Sepolia / Arbitrum Sepolia `421614`) con onboarding `0 ETH`, `>= 5 Worker indipendenti` non-custodial WDK e `>= 2 Trust Network` attivi.
  - **Target Pilot Produzione (`v0.3.x-pilot` — Q2):** `>= 1.000.000 CU/settimana` liquidate in USDt reali con retention settimanale Worker $\ge 70\%$ e $0$ incidenti di sicurezza/downgrade.

---

## NOW (In Corso — Ciclo Kaizen Attivo)

| ID | Obiettivo / Outcome | Origine (Discovery / VoC / Strategy) | Kaizen Collegati | Stato |
|---|---|---|---|---|
| **RM-04** | **Multi-Worker P2P Discovery, Distributed Trust Node & Anti-Sybil Telemetry:** passare dal singolo worker locale a una rete multi-worker gestita da `magma-trust-node` con discovery P2P Holepunch / Blind Relay, heartbeat firmati WDK, verifica deterministica anti-downgrade (spot-check su seed/logprobs) e protezione Anti-Sybil sulla telemetria hardware. | Roadmap Strategica & Scale-Out Architetturale | `KZ-010` | **Pronto — In attesa via libera Founder** |

### Ipotesi di Valore (NOW)
- **RM-04 (JTBD Orchestrazione Multi-Worker & Integrità Rete):** *Come Trusted Advisor (Operatore H24), voglio orchestrare più GPU eterogenee (`Class S/M/L`) dietro NAT domestici con heartbeat firmati WDK, failover trasparente e verifica crittografica anti-downgrade per proteggere il mio Self-Bond first-loss e garantire SLA reali.*
  - *Rischi & Dipendenze:* **Alto** — Prerequisiti `RM-03`, `RM-03.6` e `RM-03.5` **completati in `v0.2.3-gasless`**; rischi principali: complessità NAT traversal / Holepunch Blind Relay, latenza spot-check e attacchi Sybil/spoofing `nvidia-smi`.

---

## NEXT (Prossime Priorità Validate)

| ID | Obiettivo / Outcome | Ipotesi di Valore (JTBD) | Kaizen Collegati | Rischio / Dipendenze |
|---|---|---|---|---|
| **RM-05** | **Packaging Produzione Windows/Linux & Pilot Onboarding:** rilasciare binari nativi firmati (`Code Signing` per `magma-worker` e `magma-trust-node` con zero falsi positivi AV/Norton su Windows), meccanismo di Auto-Updater sicuro e onboarding guidato per i primi 5–10 Worker pilota. | *Come possessore di GPU consumer/workstation, voglio installare e avviare il nodo Magma in < 3 minuti senza blocchi antivirus né setup manuale CLI, impostando la mia policy HITL in totale sicurezza termica.* | `KZ-011` *(da pianificare post RM-04)* | **Medio** — Certificato EV/OV Code Signing Windows, pipeline CI/CD cross-platform e firma checksum rilasci. |

---

## LATER (Esplorazione & Opportunità Future)
*Temi strategici in attesa di validazione tramite `Lean Experimentation Agent` e segnali VoC post-pilot:*

- **Modelli Multimodali & Coding Agent Distribuiti (`Class L / XL`):** supporto nativo a modelli ad alto moltiplicatore CU (`Gemma 4 31B`, `Qwen 3.6 35B+`, workload multimodali e agentici multi-step) su workstation 24–48 GB VRAM e cluster sharded (`12x–30x CU`).
- **Privacy Pool (`Tier 2 — Audited`) con TEE & ZK-Verify:** esecuzione confidenziale per clienti regolamentati tramite Trusted Execution Environments (NVIDIA Confidential Computing / Intel TDX) e prove verificabili di corretta inferenza senza esporre i prompt.
- **Enterprise SLA & Marketplace Trust Networks:** catalogo multi-rete specializzato (es. *"Consumer Chat & Code"* vs *"Heavy Forge"* per batch LoRA/dataset), Delegated Staking USDt istituzionale con dashboard Real Yield e attivazione **Ecosystem Bounty Vault** con auto-tapering.
- **Estensione i18n Globale (`ES` / `FR` / `DE` / `ZH`):** localizzazione completa di Web Console, CLI HITL e documentazione oltre gli attuali `IT` e `EN` per accelerare l'adozione globale di Worker e Staker nell'ecosistema Tether.

---

## COMPLETED (Rilasci Certificati)

| ID | Obiettivo / Outcome | Kaizen Collegati | Release & Esito |
|---|---|---|---|
| **RM-01** | **Baseline Audit, Governance Multi-Agent & Git Versioning dell'MVP:** mappatura completa architettura/CMDB/roadmap, repository Git pulito con tag baseline e script QA regression one-command. | `KZ-001`, `KZ-002` | **Completato ✅ (`v0.1.1`)** — QA Gate PASS (`19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `114/114 i18n`). |
| **RM-02** | **Stabilizzazione & Feature Flag Enforcement per Multi-Client Readiness:** caricamento dinamico Feature Flag da `CLIENT_CONFIG_MATRIX.yaml`, esternalizzazione segreti/RPC via `.env`, metering CU server-side e pin versioni `@qvac/sdk`. | `KZ-003`, `KZ-004` | **Completato ✅ (`v0.1.1`)** — QA Gate PASS (`0 hardcoded secrets`, multi-profile verified). |
| **RM-03** | **Real Tether WDK Non-Custodial Wallet & Testnet EVM Settlement:** integrazione `@tetherto/wdk-wallet-evm` BIP-39 allineata a `magma-ledger` Rust, hardening `SafeERC20` e deploy live verificato su Ethereum Sepolia. | `KZ-005`, `KZ-006` | **Completato ✅ (`v0.2.0-beta`)** — Sepolia live (`MockUSDT 0x73d0b9...`, `MagmaComputeEscrow 0x94ee3f...`, E2E WDK Settle TX `0x092632...`, `20/20 Rust`, `8/8 Foundry`). |
| **RM-03.6** | **Multi-Surface Separation & Operator Packaging:** separazione UI in 4 superfici isolate per ruolo + Role Launcher `/` e packaging Docker H24 per `magma-trust-node`. | `KZ-008`, `KZ-009` | **Completato ✅ (`v0.2.2-surfaces`)** — Role Launcher `/`, 4 superfici `/app`, `/stake`, `/worker`, `/operator`, Role API Guard `403`, Docker H24 `magma-trust-node`, `166/166` i18n, QA Gate PASS (`9/9`). |
| **RM-03.5** | **Zero-ETH Onboarding: L2 EVM + Tether WDK Gasless (`ERC-4337`) + Separazione UI Pass vs Cottimo:** Smart Accounts Zero-ETH, Paymaster sponsored + USDt ERC-20, profilo/script Arbitrum Sepolia `421614`. | `KZ-007` | **Completato ✅ (`v0.2.3-gasless`)** — `@tetherto/wdk-wallet-evm-erc-4337@1.0.0-beta.26`, Safe Smart Accounts Zero-ETH, Paymaster sponsored + USDt ERC-20, profilo/script Arbitrum Sepolia `421614`, QA Gate PASS (`11/11`). |
