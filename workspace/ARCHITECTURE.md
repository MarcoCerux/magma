# Magma (`magma.crypto`) — System Architecture & Audit (`v0.5.0-harness`)

- **Progetto:** **Magma** — *Decentralized Compute & Trust Layer for Tether QVAC + WDK*
- **Versione Corrente:** `v0.5.0-harness` (`RM-07` / `KZ-013`, sopra baseline live `v0.4.1-l2-pilot`; Workspace Cargo `0.1.0`, Solidity `0.8.24`, `@qvac/sdk` `0.24.0`, `@qvac/cli` `0.19.0`, `@tetherto/wdk-wallet-evm` `1.0.0-beta.27`, `@tetherto/wdk-wallet-evm-erc-4337` `1.0.0-beta.26`, Node.js `v22.23.5`)
- **Data Aggiornamento:** 2026-11-26
- **Percorso Codebase:** `c:\Users\ceruz\Documents\QVAC`
- **Stato Repository:** Git attivo su branch `main` (`v0.1.0-mvp` → `v0.4.1-l2-pilot` → `v0.5.0-harness`; QA Gate: `35/35` Rust, `8/8` Foundry, `12/12` Node + suite unit MCP & OpenAI `/v1/*`, `187/187` i18n, `0` secret hardcoded)
- **Deployment Live Public Testnets:**
  - **Ethereum Sepolia (`11155111`):** `MagmaComputeEscrow` `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4` | `MockUSDT` `0x73d0b93c58657c6013ccaa5b0dfc456ba3965945` | 1° E2E Settle TX `0x092632a32789c1052e0f0a1c688439a7ff48852fea537a2bccdb2718823624f4` (`6/6 TX`)
  - **Arbitrum Sepolia L2 (`421614`):** `MagmaComputeEscrow` `0x8be5B00a06C5B90361D26eC86ba287D52d25e74a` | `MockUSDT` `0xDD0e2ccD94a2CF799A6cf7bc7AcFFab4b7f5D4e1` | 1° L2 Settle TX `0x53fb24583638b4cae9ce0a2e087e8628e8f9e88b37cb6ea67cb43fa674c7ce7d` (`6/6 TX`, deploy `0.00064 ETH`, Safe ERC-4337 `#0` `0x9611551F9c3eB30e8DB1b41ADD1e855ec1E3dE9e`)

---

## 1. Executive Architecture Overview

**Magma** è un layer decentralizzato di orchestrazione, fiducia economica e settlement costruito sopra **Tether QVAC** (motore di inferenza AI locale GPU/edge), **Tether WDK** (`@tetherto/wdk-wallet-evm 1.0.0-beta.27`, wallet EVM self-custodial BIP-39/BIP-44 `m/44'/60'/0'/0/{index}`) e smart contract **EVM** denominati in **USDt** (6 decimali; `MockUSDT` su Anvil locale e Ethereum Sepolia, con `SafeERC20` compatibile con Tether USDt Mainnet).

A partire da **`v0.2.0-beta`**, la piattaforma supporta sia il profilo locale (`internal-staging` su Anvil) sia il profilo testnet pubblico (`sepolia-alpha` su Ethereum Sepolia con firma non-custodial Tether WDK e configurazione/feature-flag dinamici letti da `workspace/CLIENT_CONFIG_MATRIX.yaml`). L'architettura implementa cinque meccanismi core:

1. **Cottimo Atomico (Kaizen Pull & Completion):** nessuna remunerazione per lavoro non assegnato, incompleto o consegnato oltre la `deadline`; il settlement avviene solo previa verifica crittografica dell'hash del risultato (`resultHash`).
2. **Trust Networks con Delegated USDt Staking & First-Loss Slashing:** operatori H24 (*Trusted Advisors*) espongono reti classificate per tier (`Open`, `Verified`, `Privacy`) garantite da *Self-Bond* minimo (`>= 15%` dello stake totale) soggetto a slashing prioritario (*first-loss*), con sovra-collateralizzazione `2:1` (`MAX_ACTIVE_CAPACITY_BPS = 50%`).
3. **Auto-Discovery Hardware Passport & Anti-Model-Downgrade:** la telemetria live (`nvidia-smi` + stato alimentazione AC su Windows) auto-classifica il worker in classi di modello (`Class S` 1x, `Class M` 4x, `Class L` 12x, `Class XL` 30x CU) con margine VRAM `+15%` e guardia termica; le richieste per modelli non supportati vengono bloccate con `HTTP 503` (downgrade vietato).
4. **Economia Subscription Pro-Rata + Worker Vault + Epoch Breakage:** gli abbonamenti (`SubscriptionPlan`) alimentano `subscriptionPool` on-chain; i cottimi di sessione liquidano pro-rata solo le Compute Units (CU) effettivamente eseguite (`80/9/8/3%`), accreditano il compenso nel **Worker Vault** (con *Redeem* on-demand, *Restake* manuale o *Auto-Stake* compounding) e ridistribuiscono il residuo mensile (*Breakage*) secondo la regola `40/30/27/3%`.
5. **Ecosystem Bounty Vault con Auto-Tapering:** bootstrappa la rete con *useful work* reale applicando cap giornaliero, stake minimo e sospensione automatica quando il volume commerciale organico raggiunge la soglia configurata.

### Architettura a 4 Layer (Dual-Track Runtime)

```mermaid
flowchart LR
    subgraph L1["Layer 1: Frontend Web Console & CLI"]
        UI["web/index.html\n(SPA 3 Tab: Chat, Worker/HITL, Network)"]
        I18N["web/locales/it.json & en.json\n(i18n dinamico IT/EN)"]
        CLI["magma-chat (Rust CLI)\n(--distributed / locale)"]
        I18N --> UI
    end

    subgraph L2["Layer 2: Orchestration & Trust Layer (Dual-Track)"]
        subgraph T1["Track A — Live Console (OpenJS Signed Node.js)"]
            CS["qvac-runtime/magma-console-server.mjs\n(HTTP :7710 | NDJSON | CMDB | WDK BIP-39 / cast.exe)"]
        end
        subgraph T2["Track B — Distributed Rust Stack (Pure std)"]
            TN["magma-trust-node (:7700)\n(Registry, Routing, Anti-Downgrade, OPERATOR_PK)"]
            WK["magma-worker (:7800)\n(Pre-Flight, HITL, Heartbeat 5s, WORKER_PK)"]
            CORE["magma-core / magma-telemetry /\nmagma-ledger / magma-qvac"]
            TN <-->|"HTTP JSON (/heartbeat, /claim, /infer, /finish)"| WK
            CORE -.-> TN
            CORE -.-> WK
        end
    end

    subgraph L3["Layer 3: Tether QVAC GPU Inference & Hardware Telemetry"]
        QSDK["@qvac/sdk v0.24.0 (In-Process)\n(QWEN3_8B / 4B / 600M, GEMMA4_4B)"]
        QSIDECAR["qvac-runtime/magma-qvac-server.mjs (:11435)\n(Sidecar HTTP /health, /chat - QWEN3_600M)"]
        GPU["NVIDIA RTX 3070 Laptop GPU\n(8 GiB VRAM + nvidia-smi + WMI AC Power)"]
        QSDK --> GPU
        QSIDECAR --> GPU
    end

    subgraph L4["Layer 4: EVM Settlement & Trust Layer (Anvil :8545 / Ethereum Sepolia)"]
        WDK["Tether WDK (@tetherto/wdk-wallet-evm 1.0.0-beta.27)\n/ Foundry cast.exe (Anvil locale)"]
        ESCROW["MagmaComputeEscrow.sol (Solidity 0.8.24 + SafeERC20)\n(Sepolia 0x94ee3f... | Kaizen, Staking, Vault, Breakage)"]
        USDT["MockUSDT.sol (6 decimali)\n(Sepolia 0x73d0b9... / Anvil)"]
        WDK --> ESCROW
        ESCROW <--> USDT
    end

    UI <-->|"HTTP JSON + NDJSON Stream (:7710)"| CS
    CLI <-->|"HTTP JSON (:7700)"| TN
    CS -->|"Direct SDK calls"| QSDK
    CS -->|"nvidia-smi"| GPU
    CS -->|"WDK BIP-39 / cast.exe"| WDK
    WK -->|"HTTP /chat (:11435)"| QSIDECAR
    WK -->|"nvidia-smi + PowerShell WMI"| GPU
    TN -->|"cast send (OPERATOR_PK)"| WDK
    WK -->|"cast send (WORKER_PK)"| WDK
    CLI -->|"cast send (CLIENT_PK)"| WDK
```

---

## 2. Component Map

Mappatura esaustiva di tutti i moduli reali presenti nel workspace `c:\Users\ceruz\Documents\QVAC`:

### 2.1 Rust Cargo Workspace (`Cargo.toml` — 7 crate, zero dipendenze esterne, pure `std`)

| Modulo | Tipo | Percorso Reale | Dipendenze Interne | Responsabilità Esatte |
| :--- | :--- | :--- | :--- | :--- |
| **`magma-core`** | Lib | `crates/magma-core/src/{lib,models,net_http,policy,subscription,task,tokenomics}.rs` | *(nessuna)* | Logica di dominio pura, deterministica e priva di I/O diretto: macchina a stati Kaizen (`Task`, `TaskStatus`, `TaskError`), tokenomics intera in `MicroUsdt` (`FeeSplitBps`, `PayoutBreakdown`, `BreakageBreakdown`, `pro_rata_subscription_reward`, `simulate_first_loss_slashing`), motore HITL/Pre-Flight (`evaluate_offer`, `HitlPolicy`, `PreflightDecision`), catalogo modelli QVAC e `CapabilityProfile` (`models.rs`), piani e metering CU (`SubscriptionPlan`, `UserSubscription`, `WorkloadKind`, `WorkloadMask`), client/server HTTP/1.1 e parser JSON minimale su `std::net::TcpStream` (`net_http.rs`). |
| **`magma-telemetry`** | Lib | `crates/magma-telemetry/src/lib.rs` | `magma-core` | Telemetria live GPU tramite `nvidia-smi` (`read_nvidia_snapshot`, `parse_nvidia_csv_line`: nome GPU, VRAM totale/libera MiB, temperatura °C, utilizzo %) e rilevamento alimentazione AC su Windows via PowerShell WMI `Win32_Battery` (`detect_ac_power`). |
| **`magma-ledger`** | Lib | `crates/magma-ledger/src/lib.rs` | `magma-core` | Adapter EVM `CastLedger` che invoca Foundry `cast.exe` via `std::process::Command` (`usdt_balance`, `next_task_id`, `pending_staker_rewards`, `keccak`, `subscribe_plan`, `dispatch_subscription_task`, `claim_task`, `submit_result`, `verify_and_settle`, `claim_operator_rewards`, `claim_staker_rewards`, `withdraw_protocol_fees`). Contiene le 5 coppie di chiavi dev Anvil (`LocalDevAccounts`). |
| **`magma-qvac`** | Lib | `crates/magma-qvac/src/lib.rs` | `magma-core` | Trait astratto `ComputeBackend` (`health_check`, `chat`) e implementazione `QvacHttpBackend` verso il sidecar `magma-qvac-server.mjs` (`GET /health`, `POST /chat`), con parsing del formato testuale `---CONTENT---` (`parse_sidecar_response`). |
| **`magma-worker`** | Bin | `crates/magma-worker/src/main.rs` | `magma-core`, `magma-telemetry`, `magma-ledger`, `magma-qvac` | Nodo Worker GPU. In modalità standalone stampa Passaporto Hardware + simulazione HITL/cottimo 10 USDt. In modalità `--daemon` (`:7800`) invia heartbeat ogni 5s a `magma-trust-node`, esegue Pre-Flight/HITL su `POST /claim`, inferenza QVAC su `POST /infer`, firma `claimTask`/`submitResult` con la sola `WORKER_PK` su `POST /finish`. |
| **`magma-trust-node`** | Bin | `crates/magma-trust-node/src/main.rs` | `magma-core`, `magma-ledger` | Server H24 del Trusted Advisor (`:7700`). Gestisce `NetworkRegistry` (TTL worker 180s, filtro `ac_power && temp_c <= 78`, scoring `tok_per_sec - temp_c * 0.2`), Model-Aware Routing con blocco Anti-Downgrade (`503`), orchestrazione sessioni verso i worker remoti, e firma on-chain con `OPERATOR_PK` (`dispatchSubscriptionTask`, `verifyAndSettle`). Embedda `web/index.html` via `include_str!` (ma non espone ancora gli endpoint V2 della Console). |
| **`magma-chat`** | Bin | `crates/magma-chat/src/main.rs` | `magma-core`, `magma-telemetry`, `magma-ledger`, `magma-qvac` | Client CLI E2E. Supporta modalità `--distributed` (parla solo con `magma-trust-node :7700` e usa `CLIENT_PK` per `subscribe_plan`, più claim finale in modalità demo) e modalità monolitica locale (compatibile con `run-e2e-demo.ps1`). Supporta flag `--demo` e comandi interattivi `/chat`, `/code`, `/chiudi`. |

### 2.2 Smart Contracts Solidity (`foundry.toml` — `solc 0.8.24`, `via_ir = true`, `optimizer_runs = 200`)

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`MagmaComputeEscrow.sol`** | `contracts/MagmaComputeEscrow.sol` (1.197 righe) | Contratto core monolitico: gestione Trust Network, Delegated USDt Staking O(1) share-based con unbonding 7gg, Kaizen Task State Machine, Pro-Rata CU settlement, Worker Vault (`redeem`, `restake`, `autoStake`), Epoch Breakage (`40/30/27/3%`) con guard temporale `minBreakageInterval`, First-Loss Slashing Cascade, Ecosystem Bounty Vault con Auto-Tapering, Subscription Plans & Top-Up, governance 2-step (`proposeGovernance`/`acceptGovernance`), e **`SafeERC20` low-level** compatibile con Tether USDt Mainnet. |
| **`MockUSDT.sol`** | `contracts/MockUSDT.sol` (54 righe) | Token ERC-20 di test (`mUSDt`, 6 decimali) con `mint()` pubblico per devnet Anvil e testnet Sepolia (`0x73d0b93c58657c6013ccaa5b0dfc456ba3965945`). |
| **`MagmaComputeEscrow.t.sol`** | `contracts/test/MagmaComputeEscrow.t.sol` | Suite Foundry (`8/8` test PASS): split esatto 10 USDt + redeem vault, lease scaduto, first-loss slashing cascade, Bounty Vault auto-tapering, pro-rata + restake + breakage + guard `minBreakageInterval`, Worker Auto-Stake, 2-step governance e non-standard ERC-20 `SafeERC20`. |
| **`SetupLocalMagma.s.sol`** | `contracts/script/SetupLocalMagma.s.sol` (102 righe) | Script Foundry di bootstrap locale Anvil: deploya `MockUSDT` e `MagmaComputeEscrow`, minta i saldi ai 5 account Anvil, finanzia il Bounty Vault (`5.000 mUSDt`), registra `"Magma Verified Alpha"` (`80/9/8/3%`, `20.000 mUSDt` self-bond + `80.000 mUSDt` delegated) e crea 2 piani (`Starter 10 USDt` e `Heavy Forge 250 USDt`). |
| **`DeployTestnetMagma.s.sol`** | `contracts/script/DeployTestnetMagma.s.sol` | Script Foundry di deploy e bootstrap pubblico per Ethereum Sepolia (usato per deploy live `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4`). |

### 2.3 Runtime Node.js QVAC & Tether WDK (`qvac-runtime/`)

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`magma-console-server.mjs`** | `qvac-runtime/magma-console-server.mjs` (841 righe) | Server full-stack live della Web Console su `127.0.0.1:7710` (`node.exe` firmato OpenJS). Carica `.env`/`.env.sepolia` e CMDB (`config-loader.mjs`), integra in-process `@qvac/sdk 0.24.0`, NDJSON streaming con Thinking sublevel (`/think` vs `/no_think`), metering CU autoritativo server-side (`computeAuthoritativeCu`), telemetria live `nvidia-smi`, serving statico di `web/index.html` e `web/locales/*.json`, e settlement EVM via **Tether WDK (`wdk-wallet.mjs`)** su Sepolia o `cast.exe` su Anvil locale. |
| **`wdk-wallet.mjs`** | `qvac-runtime/wdk-wallet.mjs` (241 righe) | Adapter non-custodial **Tether WDK (`@tetherto/wdk-wallet-evm 1.0.0-beta.27`)**: generazione/validazione mnemonic BIP-39, derivazione EIP-55 (`m/44'/60'/0'/0/{index}`), firma/broadcast/wait conferma con coda per nonce per account (`wdkSendContractTx`), chiamate JSON-RPC `eth_call` pure senza `cast.exe` (`wdkCallContract`), `wdkKeccak` e redazione automatica dei segreti negli errori. |
| **`config-loader.mjs`** | `qvac-runtime/config-loader.mjs` (281 righe) | Caricatore fail-fast di `.env` / `MAGMA_ENV_FILE`, profili e feature flag dinamici da `workspace/CLIENT_CONFIG_MATRIX.yaml`, validazione account runtime (modalità WDK BIP-39 vs Anvil locale) e formula deterministica di metering CU autoritativo (`computeAuthoritativeCu`). |
| **`wdk-keygen.mjs`** / **`sepolia-e2e-smoke.mjs`** | `qvac-runtime/wdk-keygen.mjs`, `qvac-runtime/sepolia-e2e-smoke.mjs` | Generatore sicuro di `.env.sepolia` (mnemonic BIP-39 senza stampa segreti a stdout) e smoke test E2E live su Ethereum Sepolia (`6/6 TX` verificate). |
| **`magma-qvac-server.mjs`** | `qvac-runtime/magma-qvac-server.mjs` (149 righe) | Sidecar HTTP locale su `127.0.0.1:11435` usato dallo stack distribuito Rust (`magma-worker` / `magma-qvac`). Carica `QWEN3_600M_INST_Q4` tramite `@qvac/sdk` ed espone `GET /health` e `POST /chat` (`---CONTENT---`). |
| **`package.json` / `package-lock.json`** | `qvac-runtime/package.json` | Manifest ESM (`type: "module"`) con versioni **pinnate esattamente**: `@qvac/sdk: "0.24.0"`, `@qvac/cli: "0.19.0"`, `@tetherto/wdk-wallet-evm: "1.0.0-beta.27"`. |

### 2.4 Frontend Web UI & i18n (`web/`)

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`index.html`** | `web/index.html` | Single-Page Application vanilla HTML/CSS/JS (attualmente Console unificata a 3 Tab per sviluppo/demo: **1. Chat & Compute Studio**, **2. Worker GPU & HITL**, **3. Trust Network & Staking**, con link explorer Etherscan/Sepolia e stato WDK). Destinata ad essere separata nelle **4 superfici di prodotto** (vedi §7). |
| **`it.json` / `en.json`** | `web/locales/{it,en}.json` | Dizionari i18n simmetrici IT/EN con auto-rilevamento (`?lang=`, `localStorage`, `navigator.language`, fallback `en`) e sostituzione dinamica DOM + prompt di sistema LLM localizzato. |

### 2.5 Script di Bootstrap, QA & Governance Operativa

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`start-magma.ps1`** | `scripts/start-magma.ps1` | Launcher Track A locale (`internal-staging`): Anvil (`:8545`) + `SetupLocalMagma.s.sol` + `magma-console-server.mjs` su `:7710`. |
| **`start-sepolia.ps1`** / **`deploy-sepolia.ps1`** | `scripts/start-sepolia.ps1`, `scripts/deploy-sepolia.ps1` | Launcher Track A su Ethereum Sepolia (`MAGMA_CLIENT_PROFILE=sepolia-alpha`, `MAGMA_ENV_FILE=.env.sepolia`, Tether WDK BIP-39) e script di deploy `DeployTestnetMagma.s.sol`. |
| **`qa-regression.ps1`** | `scripts/qa-regression.ps1` | Gate QA/Security/Regression one-command (`cargo test`, `forge test`, Node tests, secret scanner, parità chiavi i18n). |
| **`run-distributed-e2e.ps1`** / **`run-e2e-demo.ps1`** | `run-distributed-e2e.ps1`, `run-e2e-demo.ps1` | Orchestratori Track B Rust distribuito (5 processi) e demo monolitica locale. |
| **`RFC-001-magma-protocol.md`** / **`USER_JOURNEYS.md`** / **`CLIENT_CONFIG_MATRIX.yaml`** | `docs/`, `workspace/` | Specifica protocollo, User Journeys 3-sided e CMDB multi-versione/feature-flag. |
| **Toolchain portabile** | `.tools/foundry/*.exe`, `.tools/node/node-v22.23.5-win-x64/` | Binari locali Foundry (`anvil`, `forge`, `cast`, `chisel`, `solar`) e Node.js v22 firmato OpenJS. |

---

## 3. On-Chain State Machine & Tokenomics Contracts

Tutta la logica di settlement e collateralizzazione risiede in `contracts/MagmaComputeEscrow.sol` (protetta da guard `nonReentrant` custom e controllata da modifier `onlyGovernance` e `onlyOperator(networkId)`).

### 3.1 Trust Networks, Delegated Staking & First-Loss Slashing

- **Registrazione (`registerTrustNetwork`):** l'operatore deposita `initialSelfBond > 0` in USDt e sceglie `TrustTier` (`Open=0`, `Verified=1`, `Privacy=2`) e fee split (`workerBps + operatorBps + stakerBps + PROTOCOL_BPS(300) == 10_000`, con `workerBps >= 5_000`).
  - Preset standard (`magma-core::tokenomics::FeeSplitBps::preset`):
    - `Open`: `85% / 6% / 6% / 3%`
    - `Verified`: `80% / 9% / 8% / 3%` (attivo in `SetupLocalMagma.s.sol` su `"Magma Verified Alpha"`)
    - `Privacy`: `75% / 12% / 10% / 3%`
- **Paletti di sicurezza economica:**
  - `MIN_SELF_BOND_RATIO_BPS = 1_500` (**15%**): ogni `delegateStake()` o `_delegateInternal()` verifica `net.selfBond * 10_000 >= newTotalStake * 1_500`.
  - `MAX_ACTIVE_CAPACITY_BPS = 5_000` (**50%**): l'escrow attivo simultaneo (`activeEscrowVolume`) non può superare il 50% di `totalNetworkStake()` (sovra-collateralizzazione **2:1**).
  - `UNBONDING_PERIOD = 7 days`: `requestUnbonding()` rimuove le quote da `activeDelegatedShares` (stop yield) ma le mantiene in `totalDelegatedShares` (esposte a slashing per 7 giorni). `withdrawUnbonded()` valuta le quote al valore post-slashing `(req.shares * net.delegatedStake) / net.totalDelegatedShares` e verifica di non violare la capacity dei task attivi.
- **Contabilità O(1) Real Yield (`_distributeStakerYield`):** lo `stakerYield` viene ripartito pro-rata tra `net.selfBond` (accreditato in `net.operatorRewards`) e `activeDelegatedStake` (incrementando `net.accRewardPerShare` scalato a `1e18`).
- **First-Loss Slashing Cascade (`slashForFraud(taskId, extraPenalty)` — `onlyGovernance`):**
  - Applicabile a task `Submitted` (rimborsa `rewardAmount` dall'escrow + slash di `extraPenalty`) o `Settled` (slash di `rewardAmount + extraPenalty`).
  - **Ordine di assorbimento:** colpisce **prima** `net.selfBond` dell'operatore fino ad azzeramento, e **solo per l'eccedenza** intacca `net.delegatedStake` degli staker delegati. La compensazione ritorna a `bountyVaultBalance`, `net.subscriptionPool` o al `requester` diretto.

### 3.2 Kaizen Atomic Task ("Cottimo") State Machine

```mermaid
stateDiagram-v2
    [*] --> Open: createTask / dispatchBountyTask / dispatchSubscriptionTask
    Open --> Cancelled: cancelOpenTask (100% refund a requester / pool / bounty)
    Open --> Claimed: claimTask (vetting approvedWorkers se tier != Open, fissa deadline)
    Claimed --> Open: reclaimExpiredTask (block.timestamp > deadline -> 0 payout, abandonedTasks++)
    Claimed --> Submitted: submitResult (solo t.worker, <= deadline, resultHash != 0)
    Submitted --> Settled: verifyAndSettle / verifyAndSettleProRata (solo operator)
    Submitted --> Slashed: slashForFraud (solo governance)
    Settled --> Slashed: slashForFraud (solo governance)
```

- **Vincoli di lease:** `5 minutes <= leaseDuration <= 24 hours` (`_createTaskInternal`).
- **Fonti di finanziamento (`FundingSource`):** `DirectClient (0)`, `EcosystemBounty (1)`, `SubscriptionPool (2)`.
- **Tracking domanda organica:** ogni settlement non-bounty (`DirectClient` o `SubscriptionPool`) incrementa `net.commercialVolumeDay` per il calcolo giornaliero dell'auto-tapering del Bounty Vault.

### 3.3 Subscription Plans & Pro-Rata CU Settlement

- **Specializzazione Trust Network (`createSubscriptionPlan`):** l'operatore configura `priceUsdt`, `billingPeriodSecs` (`1..365 days`), `includedComputeUnits`, `topUpPricePer1kCu`, `allowedWorkloadMask` (bit 0: `InteractiveChat 1x`, bit 1: `CodingAgent 5x`, bit 2: `BatchInference 4x`, bit 3: `LoraTraining 20x`, bit 4: `Multimodal 10x`), `minJobComputeUnits` e `priorityTier`.
  - `SetupLocalMagma.s.sol` inizializza:
    - **Plan #1:** *Starter Chat & Code* — `10 mUSDt / 30gg`, `10.000 CU`, top-up `1.20 mUSDt / 1k CU`, mask `3` (Chat + Code), min `1 CU`.
    - **Plan #2:** *Heavy Forge Batch & LoRA* — `250 mUSDt / 30gg`, `400.000 CU`, top-up `0.70 mUSDt / 1k CU`, mask `28` (Batch + LoRA + Multimodal, zero chat), min `5.000 CU`.
- **Flusso Subscription:** `subscribe(planId)` e `topUpSubscription(subscriptionId, extraCu)` versano USDt in `net.subscriptionPool`. L'operatore apre cottimi di sessione con `dispatchSubscriptionTask()`.
- **Pro-Rata Settlement (`verifyAndSettleProRata(taskId, actualRewardUsed)`):**
  - Ammesso solo per `FundingSource.SubscriptionPool` con `0 < actualRewardUsed <= t.rewardAmount`.
  - Liquida esclusivamente `actualRewardUsed` secondo lo split del network (`80/9/8/3%`) e restituisce immediatamente `unusedEscrow = t.rewardAmount - actualRewardUsed` a `net.subscriptionPool`.
  - Esempio verificato (`MagmaComputeEscrow.t.sol` & Console): Pass `10.00 mUSDt / 10.000 CU` (`1.000 micro-USDt/CU`), sessione da `1.000 CU` -> liquida `1.00 mUSDt` (`0.80` Worker Vault, `0.09` Operatore + `0.016` self-bond yield, `0.064` Staker, `0.03` Protocollo) e rimette `9.00 mUSDt` in `subscriptionPool`.

### 3.4 Worker Vault, On-Demand Redeem & Auto-Stake Flywheel

Per evitare overhead gas su micro-payout e creare un flywheel di collateralizzazione, `_verifyAndSettleInternal` e `settleEpochBreakage` non trasferiscono direttamente ERC-20 al worker, ma invocano `_creditWorkerOrAutoStake(networkId, worker, amount)`:

- **Se `workerAutoStake[networkId][worker] == false`** (o se l'auto-stake violerebbe il ratio minimo `15%` di self-bond operatore): accredita `amount` in `workerVaultBalance[networkId][worker]`.
  - **`redeemWorkerEarnings(networkId)`:** prelievo on-demand in una singola transazione verso il wallet WDK del worker.
  - **`restakeWorkerEarnings(networkId, amount)`:** converte il saldo del Vault in `Delegated Stake` sul Trust Network senza prelevare (`_delegateInternal`), generando Real Yield.
- **Se `workerAutoStake[networkId][worker] == true`** (attivabile via `setWorkerAutoStake(networkId, bool)`): i guadagni vengono automaticamente compoundati in stake delegato al momento del settlement.

### 3.5 Epoch Breakage (`40% / 30% / 27% / 3%`)

A fine periodo di fatturazione, l'operatore chiama `settleEpochBreakage(networkId, breakageAmount, activeWorkers[], cuWeights[])` per liquidare la quota non spesa custodita in `net.subscriptionPool`:

| Quota | Costante Solidity | Percentuale | Destinazione On-Chain |
| :--- | :--- | :---: | :--- |
| **Active Worker Loyalty Bonus** | `BREAKAGE_WORKER_BONUS_BPS = 4_000` | **40%** | Ripartito pro-rata ai `cuWeights` dei worker attivi tramite `_creditWorkerOrAutoStake` (se `totalWeight == 0`, confluisce nello Staker Boost). |
| **Staker Pool Real-Yield Boost** | `BREAKAGE_STAKER_BOOST_BPS = 3_000` | **30%** | Distribuito via `_distributeStakerYield` tra Self-Bond e Delegated Stakers. |
| **Operator H24 Stability Reserve** | `BREAKAGE_OPERATOR_STABILITY_BPS = 2_700` | **27%** | Accreditato in `net.operatorRewards`. |
| **Protocol Fee** | residuo (`PROTOCOL_BPS = 300`) | **3%** | Accreditato in `protocolAccruedFees` (prelevabile via `withdrawProtocolFees()` verso `protocolTreasury`). |

### 3.6 Ecosystem Bounty Vault & Auto-Tapering

- **Finanziamento:** `fundBountyVault(amount)` (pubblica) alimenta `bountyVaultBalance`.
- **Policy (`configureBountyPolicy` — `onlyGovernance`):** imposta `dailyCap`, `minNetworkStake`, `autoTaperVolumeLimit` e `dispatcher` (in `SetupLocalMagma.s.sol`: `500 mUSDt/giorno`, stake minimo `50.000 mUSDt`, auto-taper a `1.000 mUSDt/giorno`, vault `5.000 mUSDt`).
- **Dispatch (`dispatchBountyTask`):** verifica `msg.sender == dispatcher`, saldo vault sufficiente, `totalNetworkStake >= minNetworkStake`, cap giornaliero UTC (`spentToday + rewardAmount <= dailyCap`) e **auto-tapering** (`net.commercialVolumeDay < autoTaperVolumeLimit`). I task bounty seguono l'identico ciclo Kaizen e split `80/9/8/3%`.

---

## 4. API & Integration Contracts

### 4.1 Live Web Console Server (`qvac-runtime/magma-console-server.mjs` — `http://127.0.0.1:7710`)

| Metodo & Path | Input (JSON) | Output / Semantica | Effetti On-Chain / Sistema |
| :--- | :--- | :--- | :--- |
| `GET /`, `GET /index.html` | — | `text/html` (`web/index.html`) | Serve la Web Console SPA. |
| `GET /locales/{lang}.json` | Path `it` \| `en` | `application/json` (`web/locales/{it,en}.json`) | Dizionario i18n (governato da `ff_i18n_auto_and_url`, fallback `en`). |
| `GET /models` | — | `{ active_model, models: CATALOG[] }` | Restituisce il catalogo dei 5 modelli con metadati bilingui, VRAM e flag `supportsThinking`. |
| `GET /health` | — | `{ status, network, tier, stake_usdt, workers_online, active_model, client_profile, deployed_version, active_feature_flags, wdk_enabled, explorer_url }` | Stato del nodo console, profilo CMDB attivo, feature flag e modalità wallet WDK/Anvil. |
| `GET /wallet/wdk` | — | `{ ok, mode, wdk_enabled, single_account, rpc_url, explorer_url, addresses }` | Espone gli indirizzi pubblici derivati via Tether WDK BIP-39 (`tether-wdk-bip39`) o configurati in `.env` (`anvil-local-cast`) senza mai esporre seed o chiavi private. |
| `GET /workers` | — | `[GpuPassport]` | Esegue `nvidia-smi` live e restituisce il passaporto hardware del worker locale. |
| `GET /balances` | — | `{ ok, client, worker, operator, staker, treasury, worker_vault, worker_auto_stake, worker_staked, subscription_pool, total_network_stake, *_addr }` | Esegue 10 chiamate parallele via JSON-RPC puro (`wdkCallContract` in modalità WDK) o `cast call` (Anvil locale). |
| `POST /route` | `{ model }` | `200 { routed: true, model, worker, gpu, temp_c }` oppure `503 { routed: false, reason }` | Verifica eligibilità hardware live (blocco Anti-Model-Downgrade controllato da `ff_anti_model_downgrade`). |
| `POST /subscribe` | — | `{ ok, tx_subscribe }` | Firma con ruolo `client` (WDK o Anvil): `approve(10_000_000)` + `subscribe(1)`. |
| `POST /session/open` | `{ model?, reward_usdt? }` | `200 { ok, task_id, model, worker, worker_endpoint, gpu, tx_dispatch, tx_claim }` oppure `503` | Verifica eligibilità, chiama `ensureModelLoaded(model)` via `@qvac/sdk`, poi `dispatchSubscriptionTask` (`operator`) e `claimTask` (`worker`), inizializzando `sessionCuUsage` autoritativo lato server. |
| `POST /session/chat/stream` | `{ task_id, system?, prompt, thinking?, workload? }` | `application/x-ndjson` stream (vedi §4.4) | Esegue `completion({ stream: true, captureThinking: true })` via `@qvac/sdk`, appende `/think` o `/no_think` (se `ff_qwen3_thinking_sublevel` è attivo), calcola `cu_cost` autoritativo server-side (`computeAuthoritativeCu`) e aggiorna transcript + `sessionCuUsage`. |
| `POST /session/close` | `{ task_id }` | `{ settled, task_id, consumed_cu, pro_rata_micro_usdt, settlement_mode, result_hash, tx_submit, tx_settle }` | Ignora qualsiasi `consumed_cu` client-side; usa `sessionCuUsage` server-side clamped in `[10, 10000]`, calcola `keccak256` del transcript, firma `submitResult` (`worker`) e `verifyAndSettleProRata` (o `verifyAndSettle` se `ff_pro_rata_cu_settlement` è disabilitato) (`operator`). |
| `POST /worker/redeem` | — | `{ ok, tx }` (o `403` se flag disabilitato) | Firma `redeemWorkerEarnings(1)` (`worker`; protetto da `ff_worker_vault_autostake`). |
| `POST /worker/restake` | — | `{ ok, amount, tx }` (o `400`/`403`) | Legge `workerVaultBalance` e chiama `restakeWorkerEarnings(1, vault)` (`worker`). |
| `POST /worker/autostake` | `{ enabled }` | `{ ok, enabled, tx }` (o `403`) | Firma `setWorkerAutoStake(1, enabled)` (`worker`). |
| `POST /epoch/breakage` | — | `{ ok, breakage_settled, tx }` (o `400`/`403`) | Legge `subscriptionPool`, chiama `settleEpochBreakage` (`operator`, protetto da `ff_epoch_breakage_40_30_27_3` e on-chain da `minBreakageInterval`) e auto-claim di Operator, Staker e Governance. |
| `POST /claim-all` | — | `{ ok: true }` | Helper demo: esegue `claimOperatorRewards`, `claimStakerRewards` e `withdrawProtocolFees`. |

### 4.2 Rust Trust Network Node (`crates/magma-trust-node` — `http://127.0.0.1:7700`)

| Metodo & Path | Input | Output / Comportamento | Note Architetturali |
| :--- | :--- | :--- | :--- |
| `GET /`, `GET /index.html` | — | `text/html` (`include_str!("../../../web/index.html")`) | **Gap noto:** mancano `/locales/*`, `/models`, `/session/chat/stream`, `/worker/*`, `/epoch/breakage`. |
| `GET /health` | — | `{ status, network, tier, stake_usdt, workers_online }` | Legge `NetworkRegistry` protetto da `Mutex`. |
| `GET /workers` | — | `[WorkerRecord]` | Restituisce tutti i worker registrati tramite `/heartbeat`. |
| `POST /heartbeat` | JSON `CapabilityProfile` | `200 { accepted: true, worker, eligible_models_count }` / `400` | Aggiorna `last_seen_secs` e capabilities del worker remoto. |
| `POST /route` | `{ model }` | `200 { routed: true, ... }` / `503 { routed: false }` | Filtra worker visti `<= 180s`, `ac_power == true`, `temp_c <= 78`, `model` in `eligible_models`; seleziona max `tok_per_sec - temp_c * 0.2`. |
| `POST /session/open` | `{ model?, reward_usdt? }` | `200 { ok, task_id, ..., tx_dispatch, tx_claim }` / `503` / `502` | Firma `dispatchSubscriptionTask` (`OPERATOR_PK`), poi inoltra `POST <worker>/claim`. |
| `POST /session/chat` | `{ task_id, system, prompt }` | Proxy risposta JSON di `POST <worker>/infer` | Non-streaming (request/response sincrono). |
| `POST /session/close` | `{ task_id }` | `{ settled, task_id, result_hash, tx_submit, tx_settle }` | Inoltra `POST <worker>/finish`, poi firma `verifyAndSettle` (full settlement, non pro-rata) con `OPERATOR_PK`. |
| `GET /balances` | — | `{ ok, client, worker, operator, staker, treasury, *_addr }` | Solo saldi ERC-20 base (non espone `worker_vault`, `worker_auto_stake`, `subscription_pool`). |
| `POST /subscribe` | — | `{ ok, tx_subscribe }` | Endpoint helper demo (`CLIENT_PK`, viola separazione chiavi in modalità demo). |
| `POST /claim-all` | — | `{ ok: true }` | Endpoint helper demo (`OPERATOR_PK`, `STAKER_PK`, `GOV_PK`). |

### 4.3 Rust Worker Daemon (`:7800`) & QVAC Sidecar (`:11435`)

- **`magma-worker --daemon` (`127.0.0.1:7800`):**
  - `GET /health` -> `{ status: "ok", worker, gpu_temp_c }`.
  - `POST /claim` (`{ task_id, model }`) -> esegue Pre-Flight live `nvidia-smi` + `evaluate_offer()`; se `Reject` risponde `503`, altrimenti firma `claimTask()` con `WORKER_PK` e inizializza il transcript.
  - `POST /infer` (`{ task_id, system, prompt }`) -> inoltra a `QvacHttpBackend` (`:11435/chat`), accumula il transcript e ritorna token reali, latenza e temperatura GPU.
  - `POST /finish` (`{ task_id }`) -> calcola `keccak` del transcript e firma `submitResult()` con `WORKER_PK`.
  - **Background thread:** ogni **5 secondi** legge `nvidia-smi` e invia `POST /heartbeat` al Trust Node.
- **`magma-qvac-server.mjs` (`127.0.0.1:11435`):**
  - `GET /health` -> `200 OK | model=... | id=...` (o `503 LOADING`).
  - `POST /chat` (`{ system, prompt }`) -> inferenza `QWEN3_600M_INST_Q4` con risposta `text/plain` delimitato da header `MODEL:`, `PROMPT_TOKENS:`, `COMPLETION_TOKENS:`, `TOTAL_TOKENS:` e marker `---CONTENT---`.

### 4.4 Protocollo Streaming NDJSON (`/session/chat/stream`)

La Console Node.js (`magma-console-server.mjs`) invia una risposta `Content-Type: application/x-ndjson; charset=utf-8` (`Cache-Control: no-cache`, `Connection: keep-alive`) con un oggetto JSON per riga (`\n`):

```json
{"type":"thinking","text":"Analizzo la richiesta..."}
{"type":"content","text":"How old are you?"}
{"type":"done","model":"Qwen 3 8B (Top Laptop)","thinking_enabled":false,"prompt_tokens":28,"completion_tokens":7,"total_tokens":35,"elapsed_ms":842,"tok_per_sec":46.3,"gpu_temp_c":61}
```

In caso di errore dopo l'invio degli header HTTP, viene emesso l'evento terminale `{"type":"error","error":"..."}`. Per i modelli con `supportsThinking: true` (`QWEN3_8B`, `QWEN3_4B`, `QWEN3_600M`), il server inietta il direttivo `/think` o `/no_think` nel prompt utente e sopprime gli eventi `thinkingDelta` in modalità Fast. Il conteggio token usa `@qvac/sdk::calcTokens` con fallback euristico `ceil(text.length / 4)`.

### 4.5 Telemetria Hardware (`nvidia-smi` & AC Power)

Entrambi gli stack invocano il comando standard NVIDIA senza dipendenze C/NVML esterne:

```text
nvidia-smi --query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu --format=csv,noheader,nounits
```

- **Rust (`magma-telemetry` + `magma-core::models`):** parsa tutti e 5 i campi + esegue query PowerShell WMI `Win32_Battery` (`BatteryStatus -eq 2` -> AC). Applica margine VRAM `1.15x` su `vram_free_mib` e soglia termica `max_start_temp_celsius = 74°C`.
- **Node.js (`magma-console-server.mjs::readGpuPassport`):** parsa i primi 4 campi (ignora `utilization.gpu` e non verifica AC power), usa `effectiveVram = Math.max(vramFree, vramTotal - 1200)` per consentire lo hot-swap di modelli quando uno è già in VRAM, applica margine `1.15x`, soglia termica `<= 78°C` e throughput statico `45.0 tok/s` (con fallback hardcoded se `nvidia-smi` fallisce).

---

## 5. Dual-Track Runtime Note & Security Boundaries

### 5.1 Perché Coesistono Due Stack (Dual-Track Architecture)

Nella release corrente `v0.2.0-beta` coesistono ancora intenzionalmente due runtime operativi (in attesa del code signing Windows e del packaging delle 4 superfici descritte in §7):

1. **Track A — Live Console Full-Stack in Node.js (`qvac-runtime/magma-console-server.mjs` + `scripts/start-magma.ps1` / `scripts/start-sepolia.ps1`):**
   - **Motivazione operativa critica (Windows AV / Norton `IDP.Generic`):** gli eseguibili Rust compilati localmente (`target/debug/*.exe` e `target/release/*.exe`) sono **privi di firma digitale Authenticode**. Su Windows con Norton Antivirus attivo, binari nativi non firmati che aprono socket HTTP locali e generano processi figli (`cast.exe`, `nvidia-smi`, `powershell`) innescano ripetutamente falsi positivi euristici **`IDP.Generic`** con quarantena immediata dei binari.
   - Eseguendo il server della Live Console tramite **`node.exe` (`v22.23.5`) firmato digitalmente dalla OpenJS Foundation**, l'intero flusso live (Web UI, QVAC SDK in-process, streaming NDJSON, telemetria GPU, settlement EVM V2) gira con **zero falsi positivi Norton**, consentendo demo, validazione UX e iterazione rapida sulla tokenomics.
2. **Track B — Stack Distribuito Nativo Rust (`magma-trust-node` + `magma-worker` + `magma-chat` + `run-distributed-e2e.ps1`):**
   - Rappresenta l'**architettura target di produzione** (impronta minima, zero GC, separazione netta dei processi e delle chiavi tra Client, Trust Network Operator e Compute Worker, logica condivisa in `magma-core`).
   - Attualmente è utilizzabile in ambienti di test/CI o previa esclusione AV, e precede di un'iterazione il Track A su alcune feature V2 (Pro-Rata settlement, Worker Vault redeem/auto-stake, Breakage, streaming NDJSON).

### 5.2 Confini di Sicurezza Attuali (Security Boundaries — `v0.2.0-beta`)

| Confine | Stato nel Track A (`magma-console-server.mjs`) | Stato nel Track B (Rust distribuito) | Rischio |
| :--- | :--- | :--- | :--- |
| **Segregazione Chiavi Private / WDK** | **Console Demo Monolitica:** le chiavi non sono più hardcoded nel sorgente (caricate fail-fast da `.env` o derivate da `MAGMA_WDK_SEED_PHRASE` via `@tetherto/wdk-wallet-evm`), **ma** la Console unificata gestisce ancora tutti i 5 ruoli nello stesso processo locale. L'isolamento rigoroso per ruolo è target della separazione nelle **4 Superfici** (§7). | **Parzialmente segregato:** `magma-worker` usa `WORKER_PK`, `magma-trust-node` usa `OPERATOR_PK` per il core flow, `magma-chat` usa `CLIENT_PK`; **tuttavia** `LocalDevAccounts` espone ancora le 5 chiavi dev Anvil nel crate `magma-ledger` e gli endpoint demo `/subscribe` e `/claim-all` del Trust Node usano chiavi di altri ruoli. | **Alto** fino alla separazione nelle 4 superfici e migrazione WDK/`alloy` lato Rust. |
| **Chiavi Hardcoded nel Sorgente** | **Risolto (`v0.1.1` / `v0.2.0-beta`):** `0` chiavi private hardcoded in `magma-console-server.mjs`; redazione automatica segreti/mnemonic negli errori (`wdk-wallet.mjs`). | Ancora presenti in `crates/magma-ledger/src/lib.rs` (`LocalDevAccounts`) e `contracts/script/SetupLocalMagma.s.sol` (devnet locale Anvil). | **Medio** (limitato a devnet Rust locale). |
| **Autenticazione & Trasporto HTTP** | Plain HTTP su `127.0.0.1:7710`, nessuna autenticazione, nessun CORS/CSRF token. | Plain HTTP su `127.0.0.1:7700` / `:7800` / `:11435` (`net_http.rs` rifiuta `https://`), nessuna firma crittografica sui messaggi heartbeat/claim/infer. | **Alto** in rete distribuita/WAN. |
| **Integrità Metering CU** | **Risolto in `v0.1.1`:** `POST /session/chat/stream` calcola `cu_cost` autoritativamente server-side (`computeAuthoritativeCu`) e `POST /session/close` ignora qualsiasi `consumed_cu` client-side. | `magma-chat` calcola `sub.consume()` localmente lato client; `magma-trust-node` liquida sempre il 100% del task. | **Medio** (aperto solo sul Track B Rust). |
| **Autorizzazioni On-Chain (`MagmaComputeEscrow.sol`)** | **Hardened in `v0.2.0-beta`:** `SafeERC20` low-level compatibile USDt Mainnet, governance 2-step (`proposeGovernance`/`acceptGovernance`), guard `minBreakageInterval` su `settleEpochBreakage`. Restano da introdurre multisig/timelock e challenge window per `slashForFraud`. | Idem (stesso contratto). | **Medio** prima di audit mainnet. |
| **Esecuzione Subprocess (`cast.exe`)** | **Risolto in modalità WDK (`v0.2.0-beta`):** in `sepolia-alpha` (`ff_real_wdk_wallet = true`), tutte le chiamate e firme avvengono in-process via `@tetherto/wdk-wallet-evm` + `ethers` JSON-RPC (`0` dipendenze da `cast.exe`). `cast.exe` resta solo per `internal-staging` locale Anvil. | Ancora attivo in `CastLedger::cast_send` (`magma-ledger`). | **Medio** (Track B Rust da migrare ad `alloy`). |

---

## 6. Technical Debt, Risks & Readiness Gaps (`v0.2.0-beta` -> `v1.0`)

### 6.1 Gap Risolti nelle Release `v0.1.1` e `v0.2.0-beta` ✅

- ✅ **Git Init & Workspace Hygiene (`v0.1.1`):** repository inizializzato su `main` con tag `v0.1.0-mvp`, `v0.1.1`, `v0.2.0-beta` e gate automatico `scripts/qa-regression.ps1`.
- ✅ **Esternalizzazione Segreti `.env` & Zero PK Hardcoded nella Console (`v0.1.1`):** `qvac-runtime/config-loader.mjs` carica `.env` / `.env.sepolia` fail-fast senza mai loggare segreti (`0` chiavi hardcoded in `magma-console-server.mjs`).
- ✅ **Feature Flag Runtime Dinamici da CMDB & Pinning Dipendenze (`v0.1.1`):** `config-loader.mjs` valuta live `workspace/CLIENT_CONFIG_MATRIX.yaml` (`ff_pro_rata_cu_settlement`, `ff_worker_vault_autostake`, `ff_epoch_breakage_40_30_27_3`, `ff_real_wdk_wallet`, ecc.); `@qvac/sdk` (`0.24.0`), `@qvac/cli` (`0.19.0`) e `@tetherto/wdk-wallet-evm` (`1.0.0-beta.27`) sono pinnati esattamente.
- ✅ **Metering CU Autoritativo Server-Side (`v0.1.1`):** `computeAuthoritativeCu()` su `/session/chat/stream` + `sessionCuUsage` autoritativo su `/session/close`.
- ✅ **SafeERC20 Compatibile Tether USDt Mainnet & Contract Hardening (`v0.2.0-beta`):** `_safeTransfer`/`_safeTransferFrom` low-level (gestiscono return vuoto non-standard di Tether USDt), `minBreakageInterval` su `settleEpochBreakage` e rotazione governance 2-step (`proposeGovernance`/`acceptGovernance`).
- ✅ **Integrazione Reale Tether WDK BIP-39 & Deploy Live Sepolia (`v0.2.0-beta`):** `qvac-runtime/wdk-wallet.mjs` (`@tetherto/wdk-wallet-evm 1.0.0-beta.27`), `DeployTestnetMagma.s.sol` live su Ethereum Sepolia (`0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4`) con smoke test E2E `6/6 TX` verificato.

### 6.2 Gap Rimanenti Prioritizzati (`v0.2.0-beta` -> `v1.0`)

#### P0 — Bloccanti di Prodotto & Go-To-Market

1. **WDK Gasless (`ERC-4337 / EIP-7702` + Paymaster su L2 EVM — `RM-03.5`):**
   - Attualmente su Ethereum Sepolia ogni transazione richiede ETH per il gas. Per l'adozione consumer su `Magma App` (e onboarding fluido degli altri ruoli), è obbligatorio integrare Account Abstraction **Gasless USDt** (`@tetherto/wdk-wallet-evm-erc-4337` o Paymaster su L2 EVM a basso costo, coperto dalla protocol fee `3%`) eliminando del tutto la necessità per gli utenti finali di possedere ETH.
2. **Separazione nelle 4 Superfici di Prodotto con Isolamento Rigoroso Chiavi WDK (§7):**
   - `web/index.html` + `magma-console-server.mjs` combinano ancora i ruoli Client, Staker, Worker e Operator in un'unica console monolitica. Occorre separare i 4 deliverable (`Magma App`, `Magma Staking Portal`, `Magma Worker Desktop`, `Magma Trust Node`) garantendo che ogni superficie detenga **esclusivamente** la propria chiave WDK e le sole azioni di propria competenza.
3. **Multi-Worker P2P, Trasporto Cifrato & Verifica Reale Anti-Downgrade (`ff_multi_worker_p2p` — `RM-04`):**
   - Il runtime opera ancora con singolo worker locale su `127.0.0.1` in plain HTTP. Mancano: trasporto P2P cifrato (Holepunch / TLS), firma crittografica EIP-191 sugli heartbeat per impedire spoofing del `CapabilityProfile`, spot-check deterministici su seed/logprobs contro il model downgrade, failover multi-worker e lock di concorrenza sui modelli caricati in VRAM.

#### P1 — Parità Stack Rust, Distribuzione & Hardening Pre-Mainnet

4. **Allineamento V2 del Ledger & Stack Distribuito Rust (`magma-ledger`, `magma-trust-node`, `magma-chat`):**
   - Portare sul Track B Rust tutte le feature V2 già attive nella Console Node.js (`verifyAndSettleProRata`, `workerVaultBalance`, `redeemWorkerEarnings`, `restakeWorkerEarnings`, `setWorkerAutoStake`, `settleEpochBreakage`, streaming NDJSON) e sostituire `CastLedger` + `LocalDevAccounts` + parser HTTP/JSON custom (`net_http.rs`) con client EVM nativo (`alloy` + `tokio` + `serde_json`) e gestione sicura delle chiavi per singolo ruolo.
5. **Code Signing Authenticode Windows per Binari Rust:**
   - Introdurre una pipeline di release firmata digitalmente (certificato Authenticode EV/OV) per `magma-worker.exe`, `magma-trust-node.exe` e `magma-chat.exe` al fine di azzerare i falsi positivi **Norton `IDP.Generic`** e distribuire **Magma Worker Desktop** come installer nativo firmato.
6. **Hardening Smart Contract & UI Residuo Pre-Mainnet:**
   - Migrare `governance` a multisig con timelock, introdurre una finestra di contestazione (*challenge window*) per `slashForFraud()`, collegare gli slider HITL e il KPI `Bounty Vault` della Web UI ai rispettivi contratti/policy reali, e aggiungere il check alimentazione AC + calibrazione throughput reale anche nella telemetria Node.js.

---

## 7. Multi-Surface Product Architecture & Packaging Matrix (4 Prodotti Separati)

Per passare dall'attuale Console unificata di sviluppo (`web/index.html` a 3 tab) a un ecosistema production-ready a 4 attori (Domanda AI, Capitale Staking, Offerta GPU, Infrastruttura Trust Network), l'architettura prodotto di Magma viene scomposta in **4 deliverable indipendenti**, ciascuno con il proprio canale di distribuzione, footprint hardware, set di permessi on-chain e **isolamento rigoroso della chiave WDK per ruolo**.

### 7.1 Matrice dei 4 Deliverable Separati per Ruolo

| Superficie / Prodotto | Target Utente & Ruolo | Packaging & Canale Distribuzione | Preview Locale (Transizione) | Footprint & Requisiti Hardware | Funzionalità & Azioni On-Chain Consentite | Isolamento Chiave WDK |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| **1. `Magma App`** | **Client AI** (Mobile / Laptop, consumatore finale) | **WebApp PWA** (`app.magma.crypto`) + App native **iOS / Android** | `/app` | **0 download GPU / QVAC**, nessuna dipendenza locale; gira su smartphone o browser leggero. | Directory Trust Network (Tier, Stake, SLA, Modelli), acquisto Pass mensile USDt (`subscribe`, `topUpSubscription`), Chat & Coding Agent AI in streaming cifrato (`Fast / Deep Thinking`), saldo CU residuo. **Zero ETH richiesti** (Gasless `ERC-4337 / EIP-7702`). | **Solo chiave WDK `client`** (Passkey / Secure Enclave + Gasless Paymaster). Nessun accesso a funzioni Worker, Operator o Staker. |
| **2. `Magma Staking Portal`** | **Delegated USDt Staker** (Fornitore di capitale di garanzia) | **WebApp 100% Browser** (`stake.magma.crypto`) | `/stake` | **0 installazione**, 100% browser con connessione Tether WDK / Web3 wallet. | Esplorazione Trust Network (Self-Bond First-Loss `>= 15%`, Uptime, storico Slashing, capacità 2:1, APY Real Yield), `delegateStake()`, `claimStakerRewards()`, `requestUnbonding()` (periodo 7gg), `withdrawUnbonded()`. | **Solo chiave WDK `staker`** (firma non-custodial dal browser/wallet). Nessun accesso a chat, inferenza o funzioni Operator/Worker. |
| **3. `Magma Worker Desktop`** | **Compute Worker** (Proprietario GPU consumer / workstation) | **Installer Desktop Firmato** (`.exe` Authenticode Windows / `.dmg` macOS / `.AppImage` Linux) | `/worker` | **Richiede GPU dedicata** (es. NVIDIA 8–48 GB VRAM). Bundle completo con **Tether QVAC Engine** + `magma-worker` daemon + telemetria `nvidia-smi` & AC power. | Auto-Discovery Hardware Passport, guardia termica & AC, Policy **HITL** (auto-accept `<= 30 min`, consenso esplicito per job lunghi), `Join Trust Network` (heartbeat firmato 5s), esecuzione inferenza QVAC, `claimTask()`, `submitResult()`, gestione **Worker Vault** (`redeemWorkerEarnings`, `restakeWorkerEarnings`, `setWorkerAutoStake`). | **Solo chiave WDK `worker`** (keystore locale cifrato sul PC del Worker). Zero visibilità sulle chiavi di Client, Staker o Operator. |
| **4. `Magma Trust Node`** | **Host / Operatore H24** (*Trusted Advisor*) | **Docker Image** (`ghcr.io/magma-crypto/trust-node`) o **binario Linux `systemd`** (`~15-25 MB`) + Admin UI leggera | `/operator` | **Gira su VPS Linux H24 senza GPU richiesta** (minimo consumo CPU/RAM; zero modelli AI locali). | Registro worker & heartbeat 5s, routing model-aware & Anti-Model-Downgrade (`503`), spot-check verifica, metering autoritativo CU, `registerTrustNetwork()` (Self-Bond `>= 15%`), `createSubscriptionPlan()`, `setWorkerApproval()`, `dispatchSubscriptionTask()`, `verifyAndSettleProRata()`, `settleEpochBreakage()`, `claimOperatorRewards()`. | **Solo chiave WDK `operator`** (isolata su server/HSM dell'Operatore). Non detiene mai chiavi Client, Worker o Staker. |

### 7.2 Diagramma Architetturale Multi-Surface & Isolamento Chiavi WDK (`flowchart TB`)

```mermaid
flowchart TB
    subgraph SURFACES["4 Superfici di Prodotto Separate (Isolamento Rigoroso Chiavi WDK per Ruolo)"]
        subgraph S1["Superficie 1 — Magma App (app.magma.crypto | PWA / iOS / Android | /app)"]
            APP["UI Client AI (0 GPU / 0 QVAC)\nDirectory TN, Pass USDt, Chat/Code Streaming"]
            K_CLI["WDK Key: CLIENT ONLY\n(Gasless ERC-4337 / EIP-7702)"]
            APP --- K_CLI
        end

        subgraph S2["Superficie 2 — Magma Staking Portal (stake.magma.crypto | 100% Browser | /stake)"]
            STK["UI Staker Dashboard (0 Installazione)\nEsplora TN (Self-Bond, Uptime, APY Real Yield)"]
            K_STK["WDK Key: STAKER ONLY\n(Browser WDK / Web3 Wallet)"]
            STK --- K_STK
        end

        subgraph S3["Superficie 3 — Magma Worker Desktop (.exe / .dmg / .AppImage firmato | /worker)"]
            WKD["Desktop App + magma-worker + Tether QVAC\nnvidia-smi / AC, Policy HITL, Worker Vault"]
            K_WRK["WDK Key: WORKER ONLY\n(Keystore Locale Cifrato)"]
            WKD --- K_WRK
        end

        subgraph S4["Superficie 4 — Magma Trust Node (Docker / Linux systemd ~15-25 MB | /operator)"]
            TNO["Admin UI + magma-trust-node H24 (VPS, 0 GPU)\nModel-Aware Routing, Anti-Downgrade, CU Metering"]
            K_OP["WDK Key: OPERATOR ONLY\n(Server Keystore / HSM)"]
            TNO --- K_OP
        end
    end

    subgraph OFFCHAIN["Piano Off-Chain (Tempo Reale, 0 Gas per Messaggio)"]
        TN_ENG["Trust Node H24 Router\n(Heartbeat Registry, Failover, Spot-Check)"]
        WK_ENG["Worker QVAC Engine\n(Inferenza GPU Locale + Streaming NDJSON)"]
    end

    subgraph ONCHAIN["Piano On-Chain — MagmaComputeEscrow.sol (EVM + USDt SafeERC20)"]
        ESC["MagmaComputeEscrow.sol\n- Trust Networks & Self-Bond (>= 15% First-Loss)\n- Delegated Staking (Unbonding 7gg, 2:1 Cap)\n- Kaizen Tasks & Pro-Rata CU Settlement\n- Worker Vault (Redeem / Restake / Auto-Stake)\n- Epoch Breakage (40/30/27/3%) & Bounty Vault"]
    end

    APP <-->|"Prompt cifrati & NDJSON Stream (0 TX)"| TN_ENG
    TNO --- TN_ENG
    WKD --- WK_ENG
    TN_ENG <-->|"Heartbeat firmato 5s, Routing & Inferenza"| WK_ENG

    K_CLI -->|"subscribe(), topUpSubscription()\n(Gasless Paymaster)"| ESC
    K_STK -->|"delegateStake(), claimStakerRewards()\nrequestUnbonding(), withdrawUnbonded()"| ESC
    K_WRK -->|"claimTask(), submitResult()\nredeem / restake / setWorkerAutoStake()"| ESC
    K_OP -->|"registerTrustNetwork(), createSubscriptionPlan()\nsetWorkerApproval(), dispatchSubscriptionTask()\nverifyAndSettleProRata(), settleEpochBreakage()"| ESC
```

### 7.3 Principi di Isolamento & Percorso di Migrazione da `v0.2.0-beta`

1. **Zero Cross-Role Key Exposure:** nessuna superficie di produzione può leggere, derivare o firmare transazioni per conto di un altro ruolo. Un operatore di Trust Network non tocca mai i fondi del Client (custoditi nel `subscriptionPool` on-chain) né il wallet del Worker; la `Magma App` non ha alcun accesso a endpoint operativi o hardware; lo `Staking Portal` interagisce esclusivamente con le view e le funzioni di staking del contratto.
2. **Separazione del Footprint Hardware:** gli utenti finali (`Magma App`) e gli staker (`Magma Staking Portal`) operano con **zero download di modelli AI o runtime QVAC**; l'Operatore H24 (`Magma Trust Node`) esegue un demone leggero (`~15-25 MB` Linux/Docker) su VPS economica senza GPU; solo chi sceglie di monetizzare la propria scheda video installa `Magma Worker Desktop` firmato.
3. **Preview Locale Unificata per Transizione (`v0.2.x`):** durante il refactoring dalla Console unificata (`web/index.html`) ai 4 repository/artefatti di rilascio, il server locale esporrà le 4 viste isolate sui path dedicati **`/app`**, **`/stake`**, **`/worker`** e **`/operator`**, applicando già lato API il controllo di perimetro per ruolo prima dello split finale dei pacchetti di distribuzione.

---

## 8. Agent Harness Integration Layer (`v0.5.0-harness` — `RM-07` / `KZ-013`)

La release **`v0.5.0-harness`** estende il piano API del Trust Node / Console server con un layer di integrazione duale per gli **Agent Harness** AI e gli IDE agentici di frontiera:

### 8.1 Pattern A — OpenAI-Compatible Drop-In Gateway (`/v1/*`)
- **Moduli:** `qvac-runtime/openai-bridge.mjs` + integrazione in `qvac-runtime/magma-console-server.mjs`.
- **Target:** harness *open-provider* (**Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose**), in cui Magma sostituisce al 100% il provider LLM cloud con 1 riga di configurazione (`base_url`).
- **Endpoint & Contratti:**
  - `GET /v1/models`: espone il catalogo modelli Magma/QVAC in formato OpenAI.
  - `POST /v1/chat/completions`: supporta **SSE streaming (`stream: true`)** e risposta JSON sincrona (`stream: false`), mappa `reasoning_effort` sul sottolivello nativo Qwen 3 (`Fast /no_think` vs `Deep /think`), applica blocco **Anti-Model-Downgrade (`HTTP 503`)** e restituisce ricevute verificabili negli header HTTP **`X-Magma-Task-Id`**, **`X-Magma-Worker-Class`**, **`X-Magma-CU-Used`** e **`X-Magma-Result-Hash`**.

### 8.2 Pattern B — Dual-Transport MCP Server & Google Antigravity Native Plugin
- **Moduli:** `qvac-runtime/magma-mcp-server.mjs` (Stdio) + endpoint `POST /mcp` (Streamable HTTP, specifica MCP `2025-03-26`) + Plugin nativo **`plugins/magma-compute/`** registrato via **`.agents/plugins.json`**.
- **Target:** IDE agentici con modello orchestratore cloud proprietario (**Google Antigravity**, **Claude Code**, **Cursor**), in cui l'agente orchestra il ragionamento ad alto livello e delega in autonomia inferenze private, analisi batch, verifiche Anti-Sybil e job GPU su una Magma Trust Network (locale o VPS remota H24) con settlement pro-rata in USDt via Tether WDK.
- **5 Tool MCP Nativi Esposti:**

| Tool MCP | Funzione & Piano di Esecuzione |
| :--- | :--- |
| **`magma_get_network_status`** | Legge salute Trust Network, peer P2P online, collateralizzazione stake e profilo CMDB attivo. |
| **`magma_list_models`** | Restituisce catalogo modelli, moltiplicatori CU, requisiti VRAM ed eligibilità hardware live (Anti-Downgrade). |
| **`magma_run_inference`** | Delega inferenze/job GPU su QVAC (`Fast / Deep Thinking`) con metering autoritativo CU e settlement pro-rata USDt. |
| **`magma_check_balances_and_vault`** | Interroga saldi on-chain USDt, `subscriptionPool` e `Worker Vault` tramite Tether WDK. |
| **`magma_run_spot_check`** | Esegue verifica deterministica Anti-Downgrade / Anti-Sybil sullo stato dei worker nella rete P2P. |
