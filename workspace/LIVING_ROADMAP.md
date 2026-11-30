# LIVING ROADMAP — Magma (`magma.crypto`)
*Ultimo aggiornamento: 2026-11-30 | Versione Core: `v0.7.1-plan-studio` | Metodologia: Outcome-Driven PM & Toyota Kaizen PDCA*

---

## North Star Metric (NSM) — ✅ Approvata dal Founder (`2026-11-24`)
- **Metrica Principale:** **Compute Units (CU) verificate & liquidate on-chain a settimana** (*Weekly Settled Verified CU*) eseguite da Worker indipendenti con SLA rispettato, **0% Model-Downgrade** e distribuzione fee reale (`80% Worker / 9% Operator / 8% Stakers / 3% Protocollo`) in USDt.
- **Metriche di Guardrail (Qualità & Economia):**
  - *Task Completion & Verification Rate:* $\ge 98\%$ dei cottimi presi in carico (*claimed*) chiusi entro la deadline senza slashing.
  - *Thermal & Hardware Safety Compliance:* $100\%$ di rispetto soglie pre-flight (`VRAM libera >= 1.15x`, `T_GPU <= 78°C`, blocco Anti-Model-Downgrade attivo + spot-check/quarantine).
  - *Zero-ETH Onboarding & Regression Pass Rate:* `0 ETH` richiesti agli utenti finali (Paymaster USDt/sponsored su L2 EVM `ERC-4337`) e $100\%$ suite QA (`35/35 Rust + 8/8 Foundry + 12/12 Node + 228/228 i18n`) verde prima di ogni rilascio.
- **Target Progressivi:**
  - **Baseline MVP (`v0.1.1` — Locale Anvil, Stabilizzata ✅):** `10.000 CU/settimana` su singolo nodo RTX 3070 (`internal-staging`), 100% flusso E2E QVAC + Escrow verificato, 0 segreti hardcoded.
  - **Target Beta Testnet (`v0.3.0-p2p` — Multi-Worker P2P, Sepolia, 4 Superfici & Gasless Ready ✅):** `>= 250.000 CU/settimana` su Testnet EVM pubblica (Sepolia / Arbitrum Sepolia `421614`) con onboarding `0 ETH`, `>= 5 Worker indipendenti` non-custodial WDK e `>= 2 Trust Network` attivi.
  - **Target Pilot Produzione (`v0.4.1-l2-pilot` — Arbitrum Sepolia L2 `421614` Live ✅, 6/6 E2E WDK):** `>= 1.000.000 CU/settimana` liquidate in USDt reali con onboarding `< 3 min`, retention settimanale Worker $\ge 70\%$ e $0$ incidenti di sicurezza/downgrade.

---

## NOW (In Corso — Ciclo Kaizen Attivo)

> ✅ **Milestone core `RM-01` → `RM-05`, Agent Harness `RM-07`, OSS Launch `RM-07.5`, QVAC Psy `RM-07.6`, Dual Landing `RM-07.7` & Operator Plan Studio `RM-07.8` (`v0.7.1-plan-studio`) Completate e Arbitrum Sepolia L2 (`421614`) Live!** Prossimo step operativo: attivazione sponsor Gasless `0 ETH` (Candide `sponsorshipPolicyId` / Pimlico key) e onboarding dei primi 5–10 Worker pilota.

| ID | Obiettivo / Outcome | Origine (Discovery / VoC / Strategy) | Kaizen Collegati | Stato |
|---|---|---|---|---|
| **RM-06** | **External Pilot Execution & Live Arbitrum Sepolia L2 + Zero-ETH ERC-4337 Paymaster (Mainnet L2 Audit Readiness):** deploy live su Arbitrum Sepolia (`421614`) + `6/6` TX E2E Tether WDK (`Worker Vault: 0.80 mUSDt`), attivazione Paymaster Gasless `0 ETH`, Pilot Kit per 5–10 Worker/Client/Staker indipendenti, raccolta telemetria North Star (`Weekly Settled Verified CU`, *Time-to-First-Heartbeat*, retention, failover/spot-check), triage VoC (`VOC_AND_BUG_TRACKER.md`) e preparazione audit per Mainnet L2. | Strategy & Pilot Validation Loop (`v0.4.0-pilot` → `v0.7.1-plan-studio`) | `KZ-012` ✅, `KZ-014` ✅ | **L2 Live ✅ (`v0.7.1-plan-studio`) — Arbitrum Sepolia `421614` deployato (`MockUSDT 0xDD0e2ccD...`, `Escrow 0x8be5B00a...`, Settle TX `0x53fb2458...`), routing deterministico EOA/ERC-4337 & Plan Studio on-chain certificati, in attesa di Candide `sponsorshipPolicyId` (o Pimlico key) e onboarding primi 5–10 Worker pilota** |

### Ipotesi di Valore (NOW)
- **RM-06 (JTBD Pilot Validation & Mainnet Trust):** *Come Founder, Trusted Advisor e Auditor di sicurezza, voglio validare sul campo con 5–10 tester esterni reali il flusso `< 3 min` Zero-ETH + P2P Multi-Worker + Agent Harness (`/v1/*` & MCP) + QVAC Psy + Operator Plan Studio e raccogliere dati oggettivi di SLA, termica e retention prima di aprire i fondi USDt reali in Mainnet L2.*
  - *Rischi & Dipendenze:* **Medio** — Dipende dall'onboarding dei primi 5–10 tester pilota, dal certificato EV/OV Authenticode di produzione (hook CI/CD già pronto), dalla stabilità Paymaster L2 e dallo scope dell'audit esterno di `MagmaComputeEscrow.sol`.

---

## NEXT (Prossime Priorità Validate)

| ID | Obiettivo / Outcome | Ipotesi di Valore (JTBD) | Kaizen Collegati | Rischio / Dipendenze |
|---|---|---|---|---|
| **RM-08** *(Post-Pilot)* | **Mainnet L2 Rollout & Ecosystem Bounty Vault Auto-Tapering:** deploy audited su L2 Mainnet con USDt/USDT0 reali, attivazione Ecosystem Bounty Vault per useful-work bootstrapping con auto-tapering automatico e apertura pubblica della Directory Trust Networks. | *Come utente AI o Staker USDt, voglio operare su un mercato aperto in USDt reali con liquidità verificata, rendimento reale da calcolo utile e SLA garantiti da Self-Bond on-chain.* | *(Da definire post `RM-06`)* | **Alto** — Subordinato al superamento dell'audit di sicurezza e al raggiungimento delle soglie North Star nel Pilot `RM-06`. |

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
| **RM-04** | **Multi-Worker P2P Discovery, Distributed Trust Node & Anti-Sybil Telemetry:** rete multi-worker con heartbeat EIP-191 firmati WDK, failover termico/TTL, spot-check anti-downgrade + quarantine, `HolepunchRelay` e Operator P2P Mesh UI. | `KZ-010` | **Completato ✅ (`v0.3.0-p2p`)** — `29/29` Rust pure-`std`, `8/8` Foundry, EIP-191 WDK Signed Heartbeats, Failover Multi-Worker termico/TTL, Anti-Sybil Telemetry, Spot-Check Anti-Downgrade + Quarantine/`slash_candidate`, `HolepunchRelay`, Operator P2P Mesh UI, QA Gate PASS (`10/10`). |
| **RM-05** | **Packaging Produzione Windows/Linux, Code Signing Authenticode & Pilot Onboarding:** pipeline CI/CD cross-platform, manifest firmato EIP-191 + `SHA256SUMS`, Auto-Updater atomico con rollback e onboarding guidato `< 3 min`. | `KZ-011` | **Completato ✅ (`v0.4.0-pilot`)** — GitHub Actions CI/CD Win+Linux + Authenticode EV/OV hook, `SHA256SUMS` + EIP-191 signed `release-manifest.json`, Auto-Updater atomico con rollback Rust+Node, onboarding guidato Worker `< 3 min`, `35/35` Rust, `8/8` Foundry, `187/187` i18n, QA Gate PASS definitivo. |
| **RM-07** | **Agent Harness Ecosystem: Antigravity Plugin + Dual-Transport MCP Server + OpenAI-Compatible Gateway:** gateway `/v1/*` SSE/JSON (`reasoning_effort`, Anti-Model-Downgrade `HTTP 503`, `X-Magma-*`), MCP Server Dual-Transport Stdio + Streamable HTTP `POST /mcp` (`2025-03-26`, `5/5` tool), Google Antigravity Plugin (`plugins/magma-compute/` + `.agents/plugins.json`) e sync Whitepaper IT/EN + `ARCHITECTURE.md`. | `KZ-013` | **DONE ✅ (`v0.5.0-harness` — certificato `2026-11-26 13:02`, `KZ-013`)** — QA Gate PASS (`0 P0`, `0 P1`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, MCP `5/5` tool, Antigravity Plugin schema OK, Whitepaper IT/EN `44/44`, `0` secret). |
| **RM-07.5** | **Open-Source Public Launch + Gemma 4 Class M Default:** `GEMMA4_4B_MULTIMODAL_Q4_K_M` default su tutti i 4 profili CMDB + runtime + i18n `IT`/`EN`, GitHub OSS Launch Pack Apache-2.0 completo (`README`, `LICENSE`, `CONTRIBUTING`, `SECURITY`, `CODE_OF_CONDUCT`, CI/templates) e Deep Git History Secret & PII Audit. | `KZ-015` | **DONE ✅ (`v0.6.0-oss-launch` — certificato `2026-11-26 15:17`, `KZ-015`)** — QA Gate PASS definitivo (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `4/4` CMDB Gemma 4 E4B default, `0` segreti in 83 file della storia Git, `0` PII/path locali su 18 file pubblici). |
| **RM-07.6** | **Tether QVAC Psy Specialized Models + Next-Gen Qwen 3.5/3.8 Multi-Tier Catalog + Google Slides IT/EN Pitch Sync:** catalogo `11` modelli (`MedPsy 4B`, `TranslatePsy 4B`, `VisionPsy Nano 460M`, `Qwen 3.5 9B`, `Qwen 3.8 27B/177B`, `Gemma 4 4B` default) con Anti-Model-Downgrade `HTTP 503` su Class L/XL, `README` live badge CI, Whitepaper IT/EN `45/45` e Google Slides Pitch IT+EN (`15` slide). | `KZ-016` | **DONE ✅ (`v0.6.1-qvac-psy` — certificato `2026-11-26 17:51`, `KZ-016`)** — QA Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `8/8` preset `@qvac/sdk@0.24.0`, `11` modelli QVAC Psy + Qwen 3.5/3.8 + Anti-Downgrade `503`, Whitepaper IT/EN `45/45`, Pitch Deck Google Slides IT+EN sincronizzati a `15` slide, `0` secret/PII). |
| **RM-07.7** | **Dual Web2 + Web3 Landing Page: GitHub Pages + IPFS-Ready `magma.crypto`:** landing page statica flagship bilingue `EN`/`IT` (`site/index.html`, `site/assets/logo.svg`, `site/.nojekyll`), CI `.github/workflows/pages.yml`, guida `docs/IPFS-MAGMA-CRYPTO-DEPLOY.md` e CMDB `magma-landing-site`. | `KZ-017` | **DONE ✅ (`v0.7.0-landing-pages` — certificato `2026-11-30 10:43`, `KZ-017`)** — QA & IPFS Portability Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` app i18n, `85/85` site EN/IT, `0` XSS, `0` CDN esterni, `0` path assoluti IPFS, `pages.yml` YAML valido, `0` secret/PII). |
| **RM-07.8** | **Operator Plan Studio On-Chain + Dynamic Client Plan Picker + Realistic `1 CU = 1,000 token-equivalents` Calibration:** calibrazione `tokens_per_cu: 1000` da CMDB, endpoint on-chain `/plans` + `/operator/plans/*` con role isolation, `/subscribe` & `/session/open` dinamici, UI *Operator Plan Studio* (`/operator`) + selettore piani live (`/app`). | `KZ-018` | **DONE ✅ (`v0.7.1-plan-studio` — certificato `2026-11-30 11:47`, `KZ-018`)** — QA Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `228/228` IT/EN i18n, `6/6` firme ABI verificate bit-per-bit contro `MagmaComputeEscrow.json`, `0` XSS, `4/4` profili CMDB con `ff_operator_plan_studio` + `tokens_per_cu: 1000`, `0` secret/PII). |
