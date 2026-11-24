# LIVING ROADMAP — Magma (`magma.crypto`)
*Ultimo aggiornamento: 2026-11-24 | Versione Core: `v0.1.0-mvp` | Metodologia: Outcome-Driven PM & Toyota Kaizen PDCA*

---

## North Star Metric (NSM) — ✅ Approvata dal Founder (`2026-11-24`)
- **Metrica Principale:** **Compute Units (CU) verificate & liquidate on-chain a settimana** (*Weekly Settled Verified CU*) eseguite da Worker indipendenti con SLA rispettato, **0% Model-Downgrade** e distribuzione fee reale (`80% Worker / 9% Operator / 8% Stakers / 3% Protocollo`) in USDt.
- **Metriche di Guardrail (Qualità & Economia):**
  - *Task Completion & Verification Rate:* $\ge 98\%$ dei cottimi presi in carico (*claimed*) chiusi entro la deadline senza slashing.
  - *Thermal & Hardware Safety Compliance:* $100\%$ di rispetto soglie pre-flight (`VRAM libera >= 1.15x`, `T_GPU <= 78°C`, blocco Anti-Model-Downgrade attivo).
  - *Zero Hardcoded Secrets & Regression Pass Rate:* $100\%$ suite QA (`19 Rust + 6 Foundry + Node syntax`) verde prima di ogni rilascio.
- **Target Progressivi:**
  - **Baseline MVP (`v0.1.0-mvp` — Locale Anvil):** `10.000 CU/settimana` su singolo nodo RTX 3070 (`internal-staging`), 100% flusso E2E QVAC + Escrow verificato.
  - **Target Beta Testnet (`v0.2.0-beta` — Q1):** `>= 250.000 CU/settimana` su Testnet EVM pubblica (Sepolia / Plasma / Arbitrum Sepolia) con `>= 5 Worker indipendenti` non-custodial WDK e `>= 2 Trust Network` attivi.
  - **Target Pilot Produzione (`v0.3.0-pilot` — Q2):** `>= 1.000.000 CU/settimana` liquidate in USDt reali con retention settimanale Worker $\ge 70\%$ e $0$ incidenti di sicurezza/downgrade.

---

## NOW (In Corso — Ciclo Kaizen Attivo)

| ID | Obiettivo / Outcome | Origine (Discovery / VoC / Strategy) | Kaizen Collegati | Stato |
|---|---|---|---|---|
| **RM-01** | **Baseline Audit, Governance Multi-Agent & Git Versioning dell'MVP:** consolidare la fotografia reale dell'MVP (`7 crate Rust`, `MagmaComputeEscrow.sol`, `magma-console-server.mjs`), inizializzare il repository Git pulito con tag `v0.1.0-mvp` e rendere ripetibile la regressione QA one-command. | Audit Iniziale & Engineering Governance | `KZ-001`, `KZ-002` | **In Corso** |
| **RM-02** | **Stabilizzazione & Feature Flag Enforcement per Multi-Client Readiness:** disaccoppiare configurazioni, segreti RPC/wallet e feature flag per cliente/ambiente (`CLIENT_CONFIG_MATRIX.yaml`, `.env`), eliminando ogni chiave privata hardcoded dalla Console MVP. | Security Audit & Multi-Client Strategy | `KZ-003`, `KZ-004` | **Pronto (Next Sprint)** |

### Ipotesi di Valore (NOW)
- **RM-01 (JTBD Interno):** *Quando il team evolve parallelamente Rust, Solidity e Web Console, ha bisogno di una baseline tracciabile, testabile con un comando e versionata su Git per iterare senza regressioni né file spuri.*
- **RM-02 (JTBD Sicurezza & Multi-Tenant):** *Quando Magma viene distribuito su ambienti diversi (`internal-staging`, `testnet-alpha`, futuri pilot), l'operatore ha bisogno di attivare/disattivare funzionalità e credenziali via configurazione esterna senza modificare né ricompilare il codice.*

---

## NEXT (Prossime Priorità Validate)

| ID | Obiettivo / Outcome | Ipotesi di Valore (JTBD) | Kaizen Collegati | Rischio / Dipendenze |
|---|---|---|---|---|
| **RM-03** | **Real Tether WDK Non-Custodial Wallet & Testnet EVM Settlement:** abilitare generazione wallet BIP-39 compatibile tra Node (`@tetherto/wdk-wallet-evm`) e Rust (`magma-ledger`), firma non-custodial e deploy verificato di `MagmaComputeEscrow` + `MockUSDT` su Testnet EVM pubblica (Sepolia / Plasma / Arbitrum Sepolia). | *Come Worker o Cliente AI, voglio possedere le mie chiavi BIP-39 e verificare ogni accredito USDt su un block explorer pubblico per fidarmi del cottimo senza intermediari custodiali.* | `KZ-005`, `KZ-006` | **Medio** — Dipende da `RM-02` (`.env` e feature flag), stabilità SDK Tether WDK e faucet gas Testnet. |
| **RM-04** | **Multi-Worker P2P Discovery, Distributed Trust Node & Anti-Sybil Telemetry:** passare dal singolo worker locale a una rete multi-worker gestita da `magma-trust-node` con discovery P2P/heartbeat firmati, verifica deterministica anti-downgrade (spot-check su seed/logprobs) e protezione Anti-Sybil sulla telemetria hardware. | *Come Trusted Advisor (Operatore H24), voglio orchestrare più GPU eterogenee (`Class S/M/L`) con verifica crittografica dell'hardware e dei risultati per proteggere il mio Self-Bond first-loss e garantire SLA reali.* | `KZ-007` *(in definizione)* | **Alto** — Complessità di rete (NAT traversal / P2P), latenza spot-check e attacchi Sybil/spoofing `nvidia-smi`. |
| **RM-05** | **Packaging Produzione Windows/Linux & Pilot Onboarding:** rilasciare binari nativi firmati (`Code Signing` per `magma-worker` e `magma-trust-node` con zero falsi positivi AV/Norton su Windows), meccanismo di Auto-Updater sicuro e onboarding guidato per i primi 5–10 Worker pilota. | *Come possessore di GPU consumer/workstation, voglio installare e avviare il nodo Magma in < 3 minuti senza blocchi antivirus né setup manuale CLI, impostando la mia policy HITL in totale sicurezza termica.* | *(Da pianificare post RM-04)* | **Medio** — Certificato EV/OV Code Signing Windows, pipeline CI/CD cross-platform e firma checksum rilasci. |

---

## LATER (Esplorazione & Opportunità Future)
*Temi strategici in attesa di validazione tramite `Lean Experimentation Agent` e segnali VoC post-pilot:*

- **Modelli Multimodali & Coding Agent Distribuiti (`Class L / XL`):** supporto nativo a modelli ad alto moltiplicatore CU (`Gemma 4 31B`, `Qwen 3.6 35B+`, workload multimodali e agentici multi-step) su workstation 24–48 GB VRAM e cluster sharded (`12x–30x CU`).
- **Privacy Pool (`Tier 2 — Audited`) con TEE & ZK-Verify:** esecuzione confidenziale per clienti regolamentati tramite Trusted Execution Environments (NVIDIA Confidential Computing / Intel TDX) e prove verificabili di corretta inferenza senza esporre i prompt.
- **Enterprise SLA & Marketplace Trust Networks:** catalogo multi-rete specializzato (es. *"Consumer Chat & Code"* vs *"Heavy Forge"* per batch LoRA/dataset), Delegated Staking USDt istituzionale con dashboard Real Yield e attivazione **Ecosystem Bounty Vault** con auto-tapering.
- **Estensione i18n Globale (`ES` / `FR` / `DE` / `ZH`):** localizzazione completa di Web Console, CLI HITL e documentazione oltre gli attuali `IT` e `EN` per accelerare l'adozione globale di Worker e Staker nell'ecosistema Tether.
