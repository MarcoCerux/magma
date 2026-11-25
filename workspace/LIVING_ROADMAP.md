# LIVING ROADMAP — Magma (`magma.crypto`)
*Ultimo aggiornamento: 2026-11-25 | Versione Core: `v0.2.0-beta` | Metodologia: Outcome-Driven PM & Toyota Kaizen PDCA*

---

## North Star Metric (NSM) — ✅ Approvata dal Founder (`2026-11-24`)
- **Metrica Principale:** **Compute Units (CU) verificate & liquidate on-chain a settimana** (*Weekly Settled Verified CU*) eseguite da Worker indipendenti con SLA rispettato, **0% Model-Downgrade** e distribuzione fee reale (`80% Worker / 9% Operator / 8% Stakers / 3% Protocollo`) in USDt.
- **Metriche di Guardrail (Qualità & Economia):**
  - *Task Completion & Verification Rate:* $\ge 98\%$ dei cottimi presi in carico (*claimed*) chiusi entro la deadline senza slashing.
  - *Thermal & Hardware Safety Compliance:* $100\%$ di rispetto soglie pre-flight (`VRAM libera >= 1.15x`, `T_GPU <= 78°C`, blocco Anti-Model-Downgrade attivo).
  - *Zero-ETH Onboarding & Regression Pass Rate:* `0 ETH` richiesti agli utenti finali (Paymaster USDt su L2 EVM) e $100\%$ suite QA (`20 Rust + 8 Foundry + Node syntax + i18n`) verde prima di ogni rilascio.
- **Target Progressivi:**
  - **Baseline MVP (`v0.1.1` — Locale Anvil, Stabilizzata ✅):** `10.000 CU/settimana` su singolo nodo RTX 3070 (`internal-staging`), 100% flusso E2E QVAC + Escrow verificato, 0 segreti hardcoded.
  - **Target Beta Testnet (`v0.2.0-beta` → `v0.2.1-gasless` — Sepolia Live ✅, L2 Gasless in Corso):** `>= 250.000 CU/settimana` su Testnet EVM pubblica (L2 Arbitrum Sepolia / Base / USDT0) con onboarding `0 ETH`, `>= 5 Worker indipendenti` non-custodial WDK e `>= 2 Trust Network` attivi.
  - **Target Pilot Produzione (`v0.3.0-pilot` — Q2):** `>= 1.000.000 CU/settimana` liquidate in USDt reali con retention settimanale Worker $\ge 70\%$ e $0$ incidenti di sicurezza/downgrade.

---

## NOW (In Corso — Ciclo Kaizen Attivo)

| ID | Obiettivo / Outcome | Origine (Discovery / VoC / Strategy) | Kaizen Collegati | Stato |
|---|---|---|---|---|
| **RM-03.5** | **Zero-ETH Onboarding: L2 EVM (Arbitrum/Base/USDT0) + Tether WDK Gasless (`@tetherto/wdk-wallet-evm-erc4337` / `7702-gasless`) + Separazione UI "Compra Pass Mensile" vs "Apri Cottimo"** | Customer Discovery (`workspace/USER_JOURNEYS.md` — Attrito Critico #1: Crypto UX Cliff) | `KZ-007` | **Pronto — Discovery Completata (`USER_JOURNEYS.md`)** |
| **RM-03.6** | **Multi-Surface Separation & Operator Packaging:** separazione della UI in 4 superfici isolate per ruolo (`/app` Client AI, `/stake` Staking Portal con `delegateStake`/`claim`/`unbonding`, `/worker` Worker Desktop UI, `/operator` Host Admin) + Container Docker H24 per `magma-trust-node` (`Dockerfile` + `docker-compose.operator.yml`). | Founder Architecture Review & Product Packaging (`workspace/ARCHITECTURE.md` Sez. 7 + `workspace/USER_JOURNEYS.md`) | `KZ-008`, `KZ-009` | **Pronto — In attesa via libera sviluppo** |

### Ipotesi di Valore (NOW)
- **RM-03.5 (JTBD Zero-ETH & Gas Efficiency):** *Come Cliente AI o Compute Worker, voglio acquistare un Pass Mensile in USDt o accettare/riscattare cottimi senza dover mai comprare o gestire ETH per il gas (Crypto UX Cliff = 0) e senza pagare transazioni superflue ad ogni sessione di chat.*
  - *Rischi & Dipendenze:* **Medio** — Prerequisiti `RM-03` **completati in `v0.2.0-beta`**; dipendenze principali: stabilità SDK `@tetherto/wdk-wallet-evm-erc4337` / `7702-gasless`, disponibilità Paymaster USDt su L2 EVM testnet (Arbitrum Sepolia / Base Sepolia) e gestione bundler `UserOperation`.
- **RM-03.6 (JTBD Multi-Surface Clarity & Operator H24):** *Come Cliente AI, Staker USDt, Worker GPU o Host Operatore, voglio un'interfaccia dedicata esclusivamente al mio ruolo (zero controlli esposti di altri attori) e — come Operatore — voglio avviare un `magma-trust-node` H24 su qualsiasi VPS economico senza GPU via Docker Compose in < 5 minuti.*
  - *Rischi & Dipendenze:* **Basso/Medio** — Isolamento guardie API per ruolo, parità i18n `IT`/`EN` su tutte le 4 superfici e ottimizzazione build multi-stage Rust Docker.

---

## NEXT (Prossime Priorità Validate)

| ID | Obiettivo / Outcome | Ipotesi di Valore (JTBD) | Kaizen Collegati | Rischio / Dipendenze |
|---|---|---|---|---|
| **RM-04** | **Multi-Worker P2P Holepunch / Blind Relay, Heartbeat firmati & Anti-Sybil:** passare dal singolo worker locale a una rete multi-worker gestita da `magma-trust-node` con discovery P2P Holepunch / Blind Relay, heartbeat firmati, verifica deterministica anti-downgrade (spot-check su seed/logprobs) e protezione Anti-Sybil sulla telemetria hardware. | *Come Trusted Advisor (Operatore H24), voglio orchestrare più GPU eterogenee (`Class S/M/L`) dietro NAT domestici con verifica crittografica dell'hardware e dei risultati per proteggere il mio Self-Bond first-loss e garantire SLA reali.* | `KZ-010` *(in definizione)* | **Alto** — Complessità NAT traversal / Holepunch Blind Relay, latenza spot-check e attacchi Sybil/spoofing `nvidia-smi`. |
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
