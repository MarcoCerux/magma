# Magma (`magma.crypto`) — Baseline Architecture Audit (`v0.1.0-mvp`)

- **Progetto:** **Magma** — *Decentralized Compute & Trust Layer for Tether QVAC + WDK*
- **Versione Baseline Auditata:** `v0.1.0-mvp` (Workspace Cargo `0.1.0`, Solidity `0.8.24`, `@qvac/sdk` `0.24.0`, `@qvac/cli` `0.19.0`, Node.js `v22.23.5`)
- **Data Audit:** 2026-11-24
- **Percorso Codebase:** `c:\Users\ceruz\Documents\QVAC`
- **Stato Repository:** Working directory locale non ancora inizializzata in Git (`.git` assente)

---

## 1. Executive Architecture Overview

**Magma** è un layer decentralizzato di orchestrazione, fiducia economica e settlement costruito sopra **Tether QVAC** (motore di inferenza AI locale GPU/edge), **Tether WDK** (wallet EVM self-custodial compatibili BIP-39/BIP-44 `m/44'/60'/0'/0/0`) e smart contract **EVM** denominati in **USDt** (6 decimali; `MockUSDT` in ambiente locale Anvil).

L'architettura dell'MVP implementa cinque meccanismi core progettati per trasformare GPU consumer/workstation (nell'ambiente locale una **NVIDIA GeForce RTX 3070 Laptop GPU** da 8 GiB VRAM) in un mercato verificabile di calcolo AI:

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
            CS["qvac-runtime/magma-console-server.mjs\n(HTTP :7710 | NDJSON Stream | nvidia-smi | cast.exe)"]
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

    subgraph L4["Layer 4: EVM Settlement & Trust Layer (Anvil :8545)"]
        CAST["Foundry cast.exe / forge.exe\n(SetupLocalMagma.s.sol)"]
        ESCROW["MagmaComputeEscrow.sol (Solidity 0.8.24)\n(Kaizen Tasks, Staking, Vault, Breakage, Bounty)"]
        USDT["MockUSDT.sol\n(ERC-20 mUSDt 6 decimali)"]
        CAST --> ESCROW
        ESCROW <--> USDT
    end

    UI <-->|"HTTP JSON + NDJSON Stream (:7710)"| CS
    CLI <-->|"HTTP JSON (:7700)"| TN
    CS -->|"Direct SDK calls"| QSDK
    CS -->|"nvidia-smi"| GPU
    CS -->|"cast call / send"| CAST
    WK -->|"HTTP /chat (:11435)"| QSIDECAR
    WK -->|"nvidia-smi + PowerShell WMI"| GPU
    TN -->|"cast send (OPERATOR_PK)"| CAST
    WK -->|"cast send (WORKER_PK)"| CAST
    CLI -->|"cast send (CLIENT_PK)"| CAST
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
| **`MagmaComputeEscrow.sol`** | `contracts/MagmaComputeEscrow.sol` (1.146 righe) | Contratto core monolitico: gestione Trust Network, Delegated USDt Staking O(1) share-based con unbonding 7gg, Kaizen Task State Machine, Pro-Rata CU settlement, Worker Vault (`redeem`, `restake`, `autoStake`), Epoch Breakage (`40/30/27/3%`), First-Loss Slashing Cascade, Ecosystem Bounty Vault con Auto-Tapering, Subscription Plans & Top-Up, Protocol Treasury. |
| **`MockUSDT.sol`** | `contracts/MockUSDT.sol` (54 righe) | Token ERC-20 di test (`mUSDt`, 6 decimali) con `mint()` pubblico per devnet Anvil e testnet Sepolia. |
| **`MagmaComputeEscrow.t.sol`** | `contracts/test/MagmaComputeEscrow.t.sol` (269 righe) | Suite Foundry (6 test E2E): split esatto 10 USDt + redeem vault, lease scaduto a 0 payout + reopen, first-loss slashing cascade (20k self-bond + 5k delegated), Ecosystem Bounty Vault, pro-rata 1 USDt + restake + epoch breakage 9 USDt, Worker Auto-Stake flywheel. |
| **`SetupLocalMagma.s.sol`** | `contracts/script/SetupLocalMagma.s.sol` (102 righe) | Script Foundry di bootstrap locale: deploya `MockUSDT` e `MagmaComputeEscrow`, minta i saldi ai 5 account Anvil, finanzia il Bounty Vault con `5.000 mUSDt`, registra `"Magma Verified Alpha"` (`80/9/8/3%`, `20.000 mUSDt` self-bond), approva il worker RTX 3070, crea 2 piani (`Starter 10 USDt` e `Heavy Forge 250 USDt`) e delega `80.000 mUSDt` dallo Staker (stake totale `100.000 mUSDt`). |

### 2.3 Runtime Node.js QVAC (`qvac-runtime/`)

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`magma-console-server.mjs`** | `qvac-runtime/magma-console-server.mjs` (610 righe) | Server full-stack live della Web Console su `127.0.0.1:7710` eseguito da `node.exe` firmato OpenJS. Integra in-process `@qvac/sdk` v0.24.0 (4 preset caricabili on-demand + 1 modello Class L per test Anti-Downgrade), NDJSON streaming con sottolivello Thinking (`/think` vs `/no_think`), telemetria live `nvidia-smi`, serving statico di `web/index.html` e `web/locales/*.json`, e bridge verso Anvil via `cast.exe` per tutto il ciclo economico V2 (inclusi Pro-Rata, Worker Vault, Auto-Stake e Epoch Breakage). |
| **`magma-qvac-server.mjs`** | `qvac-runtime/magma-qvac-server.mjs` (149 righe) | Sidecar HTTP locale su `127.0.0.1:11435` usato dallo stack distribuito Rust (`magma-worker` / `magma-qvac`). Carica `QWEN3_600M_INST_Q4` tramite `@qvac/sdk` ed espone `GET /health` e `POST /chat` con risposta testuale strutturata (`---CONTENT---`). |
| **`package.json` / `package-lock.json`** | `qvac-runtime/package.json` | Manifest ESM (`type: "module"`) con dipendenze `@qvac/sdk` (risolta a `0.24.0`) e `@qvac/cli` (risolta a `0.19.0`), attualmente dichiarate come `"latest"`. |

### 2.4 Frontend Web UI & i18n (`web/`)

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`index.html`** | `web/index.html` (1.069 righe) | Single-Page Application vanilla HTML/CSS/JS (zero build step, zero framework). Tre viste: **1. Chat & Compute Studio** (selettore modello/workload 1x-5x, toggle Fast/Deep Thinking, streaming NDJSON live con box `<details>` per il thinking, metering CU, log TX on-chain), **2. Worker GPU & HITL** (telemetria live polling 4s, Worker Vault Redeem/Restake/Auto-Stake, Passaporto Hardware, slider e modale HITL), **3. Trust Network & Staking** (KPI stake/pool/bounty, simulazione Breakage fine mese, tabella saldi live 5 ruoli con delta di sessione). |
| **`it.json` / `en.json`** | `web/locales/{it,en}.json` (116 chiavi ciascuno) | Dizionari i18n simmetrici IT/EN con auto-rilevamento (`?lang=`, `localStorage`, `navigator.language`, fallback `en`) e sostituzione dinamica DOM + prompt di sistema LLM localizzato. |

### 2.5 Script di Bootstrap, Documentazione & Governance Operativa

| File | Percorso Reale | Responsabilità Esatte |
| :--- | :--- | :--- |
| **`start-magma.ps1`** | `scripts/start-magma.ps1` | Launcher principale (Track A): termina processi residui, avvia Anvil (`:8545`), esegue `SetupLocalMagma.s.sol`, estrae `MAGMA_USDT_ADDR`/`MAGMA_ESCROW_ADDR`, avvia `magma-console-server.mjs` su `:7710`. |
| **`run-distributed-e2e.ps1`** | `run-distributed-e2e.ps1` | Orchestratore E2E 5 processi (Track B Rust): Anvil (`:8545`) + deploy + `magma-qvac-server.mjs` (`:11435`) + `magma-trust-node.exe` (`:7700`) + `magma-worker.exe --daemon` (`:7800`) + `magma-chat.exe --distributed`. |
| **`run-e2e-demo.ps1`** | `run-e2e-demo.ps1` | Orchestratore legacy monolitico: Anvil + deploy + `magma-qvac-server.mjs` + `cargo run -p magma-chat`. |
| **`RFC-001-magma-protocol.md`** / **`README.md`** | `docs/RFC-001-magma-protocol.md`, `README.md` | Specifica architetturale iniziale (Draft v0.2) e overview del progetto. |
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
| `GET /locales/{lang}.json` | Path `it` \| `en` | `application/json` (`web/locales/{it,en}.json`) | Dizionario i18n (fallback `en`). |
| `GET /models` | — | `{ active_model, models: CATALOG[] }` | Restituisce il catalogo dei 5 modelli con metadati bilingui, VRAM e flag `supportsThinking`. |
| `GET /health` | — | `{ status, network, tier, stake_usdt, workers_online, active_model }` | Stato del nodo console e modello attivo in VRAM. |
| `GET /workers` | — | `[GpuPassport]` | Esegue `nvidia-smi` live e restituisce il passaporto hardware del worker locale. |
| `GET /balances` | — | `{ ok, client, worker, operator, staker, treasury, worker_vault, worker_auto_stake, worker_staked, subscription_pool, total_network_stake, *_addr }` | Esegue 10 chiamate `cast call` su `MockUSDT` e `MagmaComputeEscrow` (network `1`). |
| `POST /route` | `{ model }` | `200 { routed: true, model, worker, gpu, temp_c }` oppure `503 { routed: false, reason }` | Verifica eligibilità hardware live (blocco Anti-Model-Downgrade). |
| `POST /subscribe` | — | `{ ok, tx_subscribe }` | `cast send` (`CLIENT_PK`): `approve(10_000_000)` + `subscribe(1)`. |
| `POST /session/open` | `{ model?, reward_usdt? }` | `200 { ok, task_id, model, worker, worker_endpoint, gpu, tx_dispatch, tx_claim }` oppure `503` | Verifica eligibilità, chiama `ensureModelLoaded(model)` via `@qvac/sdk`, poi `dispatchSubscriptionTask` (`OPERATOR_PK`) e `claimTask` (`WORKER_PK`). |
| `POST /session/chat/stream` | `{ task_id, system?, prompt, thinking? }` | `application/x-ndjson` stream (vedi §4.4) | Esegue `completion({ stream: true, captureThinking: true })` via `@qvac/sdk`, appende `/think` o `/no_think` per modelli Qwen3, aggiorna transcript in memoria. |
| `POST /session/close` | `{ task_id, consumed_cu? }` | `{ settled, task_id, consumed_cu, pro_rata_micro_usdt, result_hash, tx_submit, tx_settle }` | Calcola `keccak256` del transcript, clampa `consumed_cu` in `[10, 10000]`, moltiplica per `1000` micro-USDt/CU, firma `submitResult` (`WORKER_PK`) e `verifyAndSettleProRata` (`OPERATOR_PK`). |
| `POST /worker/redeem` | — | `{ ok, tx }` | `cast send` (`WORKER_PK`): `redeemWorkerEarnings(1)`. |
| `POST /worker/restake` | — | `{ ok, amount, tx }` (o `400` se vault vuoto) | Legge `workerVaultBalance` e chiama `restakeWorkerEarnings(1, vault)` (`WORKER_PK`). |
| `POST /worker/autostake` | `{ enabled }` | `{ ok, enabled, tx }` | `cast send` (`WORKER_PK`): `setWorkerAutoStake(1, enabled)`. |
| `POST /epoch/breakage` | — | `{ ok, breakage_settled, tx }` (o `400` se pool vuoto) | Legge `subscriptionPool` (riga 15 di `networks(1)`), chiama `settleEpochBreakage` (`OPERATOR_PK`) e poi auto-claim di Operator, Staker e Governance. |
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

Nell'MVP `v0.1.0-mvp` coesistono intenzionalmente due runtime operativi:

1. **Track A — Live Console Full-Stack in Node.js (`qvac-runtime/magma-console-server.mjs` + `scripts/start-magma.ps1`):**
   - **Motivazione operativa critica (Windows AV / Norton `IDP.Generic`):** gli eseguibili Rust compilati localmente (`target/debug/*.exe` e `target/release/*.exe`) sono **privi di firma digitale Authenticode**. Su Windows con Norton Antivirus attivo, binari nativi non firmati che aprono socket HTTP locali e generano processi figli (`cast.exe`, `nvidia-smi`, `powershell`) innescano ripetutamente falsi positivi euristici **`IDP.Generic`** con quarantena immediata dei binari.
   - Eseguendo il server della Live Console tramite **`node.exe` (`v22.23.5`) firmato digitalmente dalla OpenJS Foundation**, l'intero flusso live (Web UI, QVAC SDK in-process, streaming NDJSON, telemetria GPU, settlement EVM V2) gira con **zero falsi positivi Norton**, consentendo demo, validazione UX e iterazione rapida sulla tokenomics.
2. **Track B — Stack Distribuito Nativo Rust (`magma-trust-node` + `magma-worker` + `magma-chat` + `run-distributed-e2e.ps1`):**
   - Rappresenta l'**architettura target di produzione** (impronta minima, zero GC, separazione netta dei processi e delle chiavi tra Client, Trust Network Operator e Compute Worker, logica condivisa in `magma-core`).
   - Attualmente è utilizzabile in ambienti di test/CI o previa esclusione AV, e precede di un'iterazione il Track A su alcune feature V2 (Pro-Rata settlement, Worker Vault redeem/auto-stake, Breakage, streaming NDJSON).

### 5.2 Confini di Sicurezza Attuali (Security Boundaries)

| Confine | Stato nel Track A (`magma-console-server.mjs`) | Stato nel Track B (Rust distribuito) | Rischio |
| :--- | :--- | :--- | :--- |
| **Segregazione Chiavi Private** | **Assente (God-Mode locale):** il singolo processo Node.js detiene tutte e 5 le chiavi private Anvil (`GOV_PK`, `OPERATOR_PK`, `STAKER_PK`, `WORKER_PK`, `CLIENT_PK`) hardcoded in `const DEV`. | **Parzialmente segregato:** `magma-worker` usa `WORKER_PK`, `magma-trust-node` usa `OPERATOR_PK` per il core flow, `magma-chat` usa `CLIENT_PK`; **tuttavia** `LocalDevAccounts` espone tutte le 5 chiavi in chiaro nel crate condiviso `magma-ledger` e gli endpoint demo `/subscribe` e `/claim-all` del Trust Node usano anche `CLIENT_PK`, `STAKER_PK`, `GOV_PK`. | **Critico** fuori da Anvil locale. |
| **Chiavi Dev Anvil Hardcoded** | Presenti in `magma-console-server.mjs` (righe 43–54) e `SetupLocalMagma.s.sol` (righe 25–27). | Presenti in `crates/magma-ledger/src/lib.rs` (`LocalDevAccounts`, righe 30–50). | **Critico** se esposte/riusate su testnet pubbliche o mainnet. |
| **Autenticazione & Trasporto HTTP** | Plain HTTP su `127.0.0.1:7710`, nessuna autenticazione, nessun CORS/CSRF token. | Plain HTTP su `127.0.0.1:7700` / `:7800` / `:11435` (`net_http.rs` rifiuta `https://`), nessuna firma crittografica sui messaggi heartbeat/claim/infer. | **Alto** in rete distribuita/WAN. |
| **Integrità Metering CU** | `POST /session/close` accetta `consumed_cu` inviato dal browser client senza cross-check server-side sui token realmente generati. | `magma-chat` calcola `sub.consume()` localmente lato client; `magma-trust-node` liquida sempre il 100% del task. | **Alto** (client malevolo può sottodichiarare CU su Pro-Rata). |
| **Autorizzazioni On-Chain (`MagmaComputeEscrow.sol`)** | `governance` è un singolo EOA senza timelock né funzione di trasferimento; `settleEpochBreakage` permette all'operatore di prelevare arbitrariamente da `subscriptionPool` senza verifica on-chain della scadenza epoca; `slashForFraud` non ha finestra temporale di contestazione. | Idem (stesso contratto). | **Alto** prima di audit mainnet. |
| **Esecuzione Subprocess (`cast.exe`)** | Chiavi private passate via argomento CLI `--private-key` a `cast.exe` (visibili nella process table locale) + parsing posizionale fragile dell'output testuale. | Idem in `CastLedger::cast_send`. | **Medio-Alto** (leak chiavi in process listing + latenza/fragilità). |

---

## 6. Technical Debt, Risks & Readiness Gaps (`v0.1.0-mvp` -> `v1.0`)

Lista prioritizzata dei gap tecnici rilevati nel codice reale:

### P0 — Bloccanti Critici (Sicurezza, Reproducibilità & Correttezza On-Chain)

1. **Repository Git non inizializzato & Hygiene del Workspace:**
   - `.git` non esiste; `.gitignore` non copre `qvac-runtime/node_modules`, `/broadcast`, `*.pdb`, né i file di log generati in root. Manca controllo versione, branching strategy e CI automatizzata (`cargo test`, `forge test`).
2. **Chiavi Private Anvil Hardcoded & Integrazione Tether WDK Reale Assente:**
   - Tutte le firme passano per chiavi deterministiche Anvil passate via CLI `--private-key` a `cast.exe`. Per `v1.0` occorre sostituire `CastLedger` con un client RPC nativo (es. `alloy` in Rust, come previsto in `RFC-001`) integrato con keystore cifrati / **Tether WDK (`@tetherto/wdk-wallet-evm`)** e firma client-side non-custodial (zero chiavi client/worker sul Trust Node).
3. **Incompatibilità ERC-20 con Tether USDt Mainnet (`SafeERC20`):**
   - `MagmaComputeEscrow.sol` usa `require(usdt.transfer(...))` e `require(usdt.transferFrom(...))`. Il contratto ufficiale Tether USDt su Ethereum Mainnet non restituisce `bool`, causando revert sistematico di ogni operazione. Obbligatorio adottare pattern `SafeERC20` low-level prima di qualsiasi deploy su chain con USDt reale.
4. **Hardening Smart Contract (Governance, Breakage Proof & Challenge Window):**
   - Aggiungere governance multisig/timelock e rotazione sicura; vincolare `settleEpochBreakage` a epoche/scadenze verificabili (impedendo all'operatore di svuotare `subscriptionPool` di abbonamenti attivi); introdurre finestra di contestazione per `slashForFraud` e gestione `active = false` per network disattivati.
5. **Metering CU Lato Client non Trustless:**
   - In `magma-console-server.mjs`, `consumed_cu` arriva dal frontend (`POST /session/close`). Il conteggio CU e la quota residua devono essere tracciati autoritativamente server-side (Trust Node + ricevute firmate dal Worker) e ancorati nell'hash di verifica.

### P1 — Gap Architetturali e di Parità Funzionale (Dual-Track -> Single Production Stack)

6. **Drift Funzionale tra Track Rust e Track Node.js:**
   - `magma-trust-node` e `magma-ledger` non implementano ancora le feature V2 presenti nel contratto e nella Console Node.js (`verifyAndSettleProRata`, `workerVaultBalance`, `redeemWorkerEarnings`, `restakeWorkerEarnings`, `setWorkerAutoStake`, `settleEpochBreakage`, `/models`, `/locales/*`, streaming NDJSON). Inoltre `magma-chat` controlla `usdt.balanceOf(WORKER_ADDR)` dopo `verifyAndSettle` senza invocare `redeemWorkerEarnings()`, producendo delta `0.00` sul wallet worker rispetto al nuovo comportamento Worker Vault.
7. **Singolo Worker Locale vs Rete P2P Multi-Worker:**
   - Il sistema opera solo su `127.0.0.1` con un singolo worker. Mancano: trasporto P2P/TLS autenticato (o integrazione trasporto P2P QVAC), identità crittografica dei worker su `/heartbeat` (firma EIP-191/Ed25519 per evitare spoofing di `CapabilityProfile`), verifica reale anti-model-downgrade (spot-check logprobs/seed invece del solo check dichiarativo), e scheduling concorrente multi-worker (oggi `magma-console-server.mjs` gestisce un solo `modelId` globale non protetto da lock su richieste concorrenti).
8. **Code Signing per Eseguibili Rust Windows:**
   - Per eliminare la dipendenza strutturale dal Track A Node.js e superare i falsi positivi **Norton `IDP.Generic`**, è necessario introdurre una pipeline di release con firma digitale **Authenticode EV/OV** per `magma-worker.exe`, `magma-trust-node.exe` e `magma-chat.exe`.

### P2 — Operatività, Configurazione & Qualità Ingegneristica

9. **Feature Flag Runtime non Esternalizzati:**
   - `workspace/CLIENT_CONFIG_MATRIX.yaml` dichiara `active_feature_flags` per ambiente/cliente, ma né `magma-console-server.mjs`, né i crate Rust, né `web/index.html` caricano o valutano file di configurazione/feature flag a runtime.
10. **Pinning Dipendenze & Configurazione Frammentata:**
    - `qvac-runtime/package.json` usa `"@qvac/sdk": "latest"` e `"@qvac/cli": "latest"` (rischio breaking change non deterministico); `scripts/start-magma.ps1` logga `QWEN3_600M_INST_Q4` mentre `magma-console-server.mjs` carica `QWEN3_8B_INST_Q4_K_M`; `run-distributed-e2e.ps1` punta a `target\debug\*.exe` invece di release.
11. **Parser HTTP/JSON Custom & Telemetria/UI Parzialmente Simulate:**
    - `crates/magma-core/src/net_http.rs` usa string-matching manuale whitespace-sensitive (da migrare a `serde_json` + stack async `tokio`/`axum` o `hyper` con TLS).
    - In `web/index.html`, gli slider HITL (`30 min`, `74 °C`) e la modale di consenso sono solo simulazione frontend non collegata a `HitlPolicy`, il `Bounty Vault` (`5,000 mUSDt`) è statico in HTML invece che letto on-chain, e `readGpuPassport()` in Node.js non verifica lo stato AC power né calibra dinamicamente `tok_per_sec`.
