# MAGMA — Official Open-Source Whitepaper

> English edition: [WHITEPAPER-magma-protocol.en.md](./WHITEPAPER-magma-protocol.en.md)

**Decentralized Compute, Trust & Autonomous Agent Execution Layer for Tether QVAC + WDK**

- **Versione Whitepaper:** `v1.1`
- **Baseline Verificata su Codice & Testnet:** `v0.9.0-freemium-pool` (`46/46` Rust, `20/20` Foundry + `1,000` extended fuzz, `13/13` Node.js, `258/258` chiavi IT/EN, EIP-170 `23,893 / 24,576 B`, Arbitrum Sepolia L2 & Ethereum Sepolia L1 Live, Audit-Ready)
- **Repository Open-Source:** [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma) (`Apache-2.0`, Zero Token Speculativi, 100% USDt)
- **Landing Page Bilingue Live:** [https://marcocerux.github.io/magma](https://marcocerux.github.io/magma)
- **Autore / Voce:** Co-Founder & Principal Architect — Magma Protocol
- **Data:** 2026-12-03

---

## Abstract Esecutivo

L'intelligenza artificiale sta diventando l'infrastruttura cognitiva del mondo moderno, ma il suo substrato computazionale è concentrato nelle mani di una manciata di hyperscaler centralizzati. **Magma Protocol** è un protocollo open-source (`Apache-2.0`) che costruisce il **Compute & Trust Layer** sopra **Tether QVAC** (inferenza AI locale GPU/edge), **Tether WDK** (wallet EVM self-custodial BIP-39 ed ERC-4337 Gasless) e **Holepunch** (trasporto P2P NAT-friendly).

A differenza dei progetti DePIN basati su token inflazionistici privi di domanda organica, Magma adotta una tesi radicalmente sobria: **zero token di governance speculativi, settlement nativo al 100% in USDt (6 decimali)**, **Real Yield** generato esclusivamente da lavoro computazionale utile verificato, e **Cottimo Atomico Kaizen** (*nessuna remunerazione per lavoro non assegnato, incompleto o scaduto*).

Il protocollo disaccoppia in modo pulito quattro attori tramite **4 prodotti separati con isolamento rigoroso delle chiavi WDK**:
1. **`Magma App`** (Client AI & Agent users, zero GPU locale, onboarding Zero-ETH via ERC-4337 e accesso istantaneo **Try Free 8 GB Network** a `0 USDt`).
2. **`Magma Staking Portal`** (Delegated USDt Stakers che forniscono collateralizzazione globale `2:1` per *Real Yield*).
3. **`Magma Worker Desktop`** (proprietari di GPU consumer/workstation protetti da telemetria termica live e policy *Human-in-the-Loop*).
4. **`Magma Trust Node`** (operatori H24 su VPS Linux senza GPU, garanti economici con *Self-Bond First-Loss* `>= 15%`, dotati di **Operator Plan Studio** e gestione **Freemium Growth Pool**).

Oltre alla chat consumer, Magma inaugura una frontiera strategica progettata per la domanda AI del 2026+: l'ecosistema **Agent Harness** — implementato con un modello duale complementare che unisce un **Gateway OpenAI-Compatible Drop-In (`/v1/models`, `/v1/chat/completions`)** per harness open-provider (Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose), un **Dual-Transport MCP Server + Plugin nativo Google Antigravity (`plugins/magma-compute/`)** per delegare calcolo GPU decentralizzato anche da IDE agentici di frontiera (Google Antigravity, Claude Code, Cursor), e il blueprint del **`Magma Kaizen Harness`** nativo per *Coding Bounties* deterministici in sandbox (`cargo test` / `forge test` / `pytest`) con settlement atomico in USDt.

Questo documento non è una promessa teorica: ogni meccanismo, formula e invariante di solvibilità qui descritta è ancorata alla baseline audit-ready **`v0.9.0-freemium-pool`** su [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma) — con pricing calibrato di mercato (`$0.05–$1.50 / 1M` token), **Mainnet Solvency Hardening** (cap globale `2:1` + bucket di scadenza per-epoca), **Weighted Fair Routing (SWRR)**, **Freemium Unified Network** on-chain, catalogo multi-tier a 11 modelli (inclusa la famiglia verticale **Tether QVAC Psy**) e contratti `v0.9.0` già deployati e verificati end-to-end su **Arbitrum Sepolia (`421614`)** ed **Ethereum Sepolia (`11155111`)**, pronti per l'External Security Audit (`docs/AUDIT-PACK-v0.9.0.md`).

---

## Manifesto — Freedom Compute

> *"Bitcoin ha restituito la sovranità monetaria all'individuo. USDt ha portato la stabilità del dollaro nelle tasche di centinaia di milioni di persone senza banche. Il prossimo fronte della libertà digitale è il calcolo cognitivo."*

Oggi chiunque possieda uno smartphone o un laptop è costretto a un dilemma artificiale: o cede ogni proprio pensiero, codice sorgente e documento aziendale ai data center di tre monopoli cloud AI — pagando abbonamenti opachi soggetti a censura, *silent model downgrade* e lock-in — oppure resta escluso dai modelli frontier perché non possiede una workstation da migliaia di euro.

Dall'altra parte del mondo, milioni di GPU potenti (RTX laptop, workstation creative, rig locali) rimangono inattive per il 70–90% della giornata. Connettere questa capacità dormiente a chi ha bisogno di intelligenza artificiale non è solo un problema di rete: è un problema di **fiducia verificabile**, **sicurezza hardware** e **incentivi economici sani**.

**Magma nasce per costruire *Freedom Compute*:** un mercato aperto, non-custodial, privo di rendite parassitarie e di tokenomics da casinò, in cui:
- l'utente mobile o lo sviluppatore di agenti può iniziare gratis sulla rete consumer 8 GB e pagare in **USDt** solo ciò che consuma realmente, senza mai dover capire cosa sia il gas;
- il proprietario di una GPU guadagna fino all'**80% del valore generato** proteggendo la propria macchina con regole termiche ed energetiche inviolabili;
- l'operatore di rete mette **capitale proprio a primo rischio (*skin in the game*)** per garantire qualità, solvibilità, privacy e zero frodi;
- il codice resta per sempre **Apache-2.0 Open Source**, auditabile da chiunque e impossibile da catturare.

---

## 1. Il Problema: Il Monopolio Cloud AI & Il Fallimento dei Token DePIN

L'infrastruttura AI globale soffre oggi di tre fratture strutturali che nessuna soluzione esistente risolve simultaneamente.

### 1.1 Il Monopolio Estrattivo del Cloud AI
1. **Asimmetria di Privacy & Censura:** ogni prompt, repository aziendale o workflow agentico transita in chiaro su server centralizzati con termini di servizio unilaterali, logging opaco e rischio di sospensione account.
2. **Opacità di Esecuzione (*Silent Model Downgrade*):** nei servizi API centralizzati l'utente non ha prova crittografica che la risposta sia stata generata dal modello pesante pagato (es. 31B/70B) anziché da un modello quantizzato o distillato più economico durante i picchi di traffico.
3. **Economia da Abbonamento Unilaterale (*Breakage* Estrattivo):** negli abbonamenti AI flat da 20 USD/mese, la quota inutilizzata a fine mese (*breakage*) viene incamerata integralmente dal provider centralizzato invece di remunerare chi mantiene attiva la capacità computazionale.

### 1.2 Perché l'Inferenza Locale Pura (QVAC da Solo) Non Basta
**Tether QVAC** risolve brillantemente l'esecuzione AI locale, privata e priva di intermediari sul proprio dispositivo. Tuttavia, il solo runtime locale incontra un limite fisico insuperabile:
- uno smartphone o un ultrabook leggero **non può eseguire localmente** modelli da 8B, 31B o 300B+ parametri per coding agent complessi o fine-tuning LoRA;
- mettere in comunicazione la GPU di uno sconosciuto con uno smartphone remoto introduce immediatamente i problemi classici dei sistemi distribuiti aperti: **chi verifica che il nodo remoto non sostituisca il modello? Chi garantisce che il worker non abbandoni un job dopo 40 minuti? Chi tutela il PC domestico del worker da surriscaldamento o da micro-transazioni non sostenibili?**

### 1.3 Il Fallimento Strutturale dei Token DePIN Inflazionistici
La prima generazione di reti "Decentralized AI / DePIN" ha tentato di risolvere il cold-start stampando un token nativo volatile per sussidiare nodi GPU vuoti. Questo modello genera una spirale distruttiva prevedibile:
1. **Domanda Fittizia & Mercenari:** i worker entrano solo per farmare emissioni inflazionistiche e vendono immediatamente sul mercato secondario (*sell pressure* costante).
2. **Incompatibilità Aziendale & Fiscale:** nessun CFO, sviluppatore o utente mobile vuole detenere un token volatile per pagare una sessione di coding AI o gestire un bilancio operativo.
3. **Attrito Regolamentare:** rendimenti promessi tramite emissione di nuovi token su capitale fermo attivano classificazioni ad alto rischio normativo (MiCA / securities).

**La conclusione progettuale di Magma è netta:** una rete di calcolo decentralizzato sopravvive nel lungo periodo **solo se regolata in moneta stabile reale (USDt)**, alimentata da **lavoro utile pagato dalla domanda**, e protetta da **collaterale economico esplicito**.

---

## 2. La Tesi Strategica: L'Ultimo Miglio di Tether QVAC + WDK + USDt

Magma non compete con Tether: ne rappresenta il **completamento naturale di protocollo** — l'ultimo miglio economico e fiduciario tra i tre pilastri tecnologici dell'ecosistema Tether/Holepunch:

1. **Tether QVAC (`@qvac/sdk`):** il motore di esecuzione AI locale e deterministico su GPU consumer e workstation (inferenza GGUF/quantizzata, token accounting nativo, streaming `thinkingDelta` / `contentDelta`).
2. **Tether WDK (`@tetherto/wdk-wallet-evm` & `@tetherto/wdk-wallet-evm-erc-4337`):** il layer wallet self-custodial BIP-39/BIP-44 e Account Abstraction **ERC-4337** (Safe Smart Account v0.3.0 + EntryPoint v0.7 + Paymaster) che abilita l'onboarding **Zero-ETH**.
3. **Holepunch (Trasporto P2P NAT-Friendly):** l'astrazione di comunicazione outbound-only (`HolepunchRelay`) per raggiungere worker domestici dietro router/NAT senza esporre porte pubbliche.

### Perché USDt + Real Yield + Zero-ETH Cambiano l'Equazione

| Dimensione | Modello DePIN Classico | Architettura Magma Protocol |
| :--- | :--- | :--- |
| **Unità di Conto & Settlement** | Token nativo volatile e inflazionistico | **100% USDt** (6 decimali, `SafeERC20` Mainnet-ready) |
| **Origine dello Yield** | Stampa inflazionistica di nuovi token | **100% Real Yield** da fee di calcolo utile verificato (`80/9/8/3%` + Breakage `40/30/27/3%`) |
| **Profilo Regolamentare (MiCA-friendly)** | Alto rischio (interessi passivi / emissione token) | Remunerazione per servizio computazionale e garanzia operativa SLA (*collateralized service fee*) |
| **Acquisizione Utenti & Onboarding** | Acquisto ETH + bridge + gestione gas | **Try Free (`0 USDt`, Rete 8 GB)** + **Zero-ETH Onboarding** via WDK ERC-4337 Paymaster su L2 EVM |
| **Cold-Start Bootstrapping** | Sussidi permanenti su GPU idle | **Ecosystem Bounty Vault** (Auto-Tapering) + **Freemium Growth Pool** auto-finanziato senza deficit |
| **Tutela del Proprietario GPU** | Demone opaco H24 | **Pre-Flight Hardware/Termico + Policy HITL** (auto-accept o consenso umano esplicito) |

### 2.1 Supporto Nativo alla Famiglia Tether QVAC Psy & Vertical Trust Networks (Catalogo 11 Modelli)

Una sinergia chiave di Magma è il supporto nativo alla famiglia di modelli specializzati **Tether QVAC Psy** (esposti direttamente in `@qvac/sdk@0.24.0`), che abilita la nascita di **Vertical Trust Networks** specializzate per dominio e monetizzate pro-rata in **USDt via Tether WDK**:

- **Verticali QVAC Psy Attivi (`@qvac/sdk@0.24.0`):**
  - **`MedPsy 4B`** (`HEALTHCARE_4B_MEDICAL_Q4_K_M`, `Class M • 4x CU`): ragionamento clinico e supporto medico privacy-preserving.
  - **`TranslatePsy 4B`** (`TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M`, `Class M • 4x CU`): traduzione neurale ad alta precisione su 19+ lingue.
  - **`VisionPsy Nano 460M`** (`VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M`, `Class S • 1x CU`): visione multimodale e OCR ultra-leggeri su edge GPU.
  - **Roadmap QVAC Psy:** **`TranscribePsy 250M`** (speech-to-text edge) e **`BotPsy 0.8B`** (tool-calling agentico nativo).
- **Catalogo Multi-Tier Completo (`11` Modelli, Zero Silent Downgrade `HTTP 503`):**
  - **Class S (`1x CU`, `$0.05/1M` tok, 2–4 GB):** `Qwen 3 0.6B` (`QWEN3_600M_INST_Q4`), `VisionPsy Nano 460M`.
  - **Class M (`4x CU`, `$0.20/1M` tok, 8–16 GB):** **`Gemma 4 E4B`** (`GEMMA4_4B_MULTIMODAL_Q4_K_M`, default), `Qwen 3.5 9B`, `Qwen 3 8B` (`Fast / Deep Thinking`), `Qwen 3 4B`, `MedPsy 4B`, `TranslatePsy 4B`.
  - **Class L (`12x CU`, `$0.60/1M` tok, 24–48 GB):** `Gemma 4 31B`, `Qwen 3.8 27B`.
  - **Class XL (`30x CU`, `$1.50/1M` tok, 128+ GB Cluster/Sharded):** `Qwen 3.8 Flash-Next 177B MoE` / `Qwen 3.5 397B`.

---

## 3. Architettura del Sistema a 4 Layer & 4 Prodotti Separati

Un principio architetturale non negoziabile di Magma è la **netta separazione tra piano Off-Chain e piano On-Chain**:
- **Piano Off-Chain (Tempo Reale, 0 TX e 0 Gas per Messaggio):** esecuzione AI QVAC, streaming NDJSON token-by-token (`Fast / Deep Thinking`), telemetria live `nvidia-smi`/AC, heartbeat P2P firmati EIP-191, **Weighted Fair Routing (SWRR)**, failover multi-worker, selezione Free-Tier anti-self-farming e spot-check.
- **Piano On-Chain (`MagmaComputeEscrow.sol` su EVM L2):** garanzie economiche (Self-Bond First-Loss, Delegated Stake con cap globale `2:1`), custody dei Pass in `subscriptionPool` con bucket di scadenza per-epoca, macchina a stati del cottimo, settlement pro-rata CU, Worker Vault, Breakage di fine epoca e **Freemium Growth Pool** per Trust Network.

### 3.1 Le 4 Superfici di Prodotto & Isolamento Rigoroso delle Chiavi WDK

Magma separa l'ecosistema in **4 prodotti distinti**, ciascuno con il proprio packaging, requisito hardware e **perimetro crittografico isolato (una sola chiave WDK per ruolo; nessuna superficie espone azioni o segreti di altri ruoli)**:

| Superficie / Prodotto | Ruolo & Utente | Packaging & Canale | Preview Locale | Requisiti Hardware | Azioni On-Chain & Perimetro Chiave WDK |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **1. `Magma App`** | Client AI & Agent Consumer | WebApp PWA + iOS/Android | `/app` | **0 GPU / 0 download QVAC** | **Solo chiave WDK `client`** (ERC-4337 Gasless): **Try Free (`0 USDt`, Rete 8 GB)**, Directory TN, selettore dinamico piani, `subscribe()`, `topUpSubscription()`, Chat/Code streaming. |
| **2. `Magma Staking Portal`** | Delegated USDt Staker | WebApp 100% Browser | `/stake` | **0 installazione** (Browser + WDK/Web3) | **Solo chiave WDK `staker`**: analisi Self-Bond/Uptime/APY, `delegateStake()`, `claimStakerRewards()`, `requestUnbonding()` (7gg), `withdrawUnbonded()`. |
| **3. `Magma Worker Desktop`** | Compute Worker GPU | Installer firmato `.exe`/`.dmg`/`.AppImage` | `/worker` | **GPU dedicata** + bundle Tether QVAC + `magma-worker` | **Solo chiave WDK `worker`** (keystore cifrato locale): telemetria `nvidia-smi`/AC, HITL, `claimTask()`, `submitResult()`, Worker Vault (`redeem`, `restake`, `autoStake`). |
| **4. `Magma Trust Node`** | Host / Operatore H24 (*Trusted Advisor*) | Docker Image (`Dockerfile` + `docker-compose.operator.yml`) / binario Linux `systemd` (`~15–25 MB`) + Admin UI | `/operator` | **VPS Linux H24 senza GPU richiesta** | **Solo chiave WDK `operator`** (server keystore/HSM): `registerTrustNetwork()`, **Operator Plan Studio** (`createSubscriptionPlan`, `setSubscriptionPlanActive`), `configureFreeTier()`, `settleFreeTierPool()`, `setWorkerApproval()`, `dispatchSubscriptionTask()`, `verifyAndSettleProRata()`, `settleEpochBreakage()`. |

### 3.2 Diagramma Architetturale Multi-Surface & Confine Off-Chain / On-Chain

```mermaid
flowchart TB
    subgraph SURFACES["Layer 1 — 4 Prodotti Separati con Isolamento Rigoroso Chiavi WDK"]
        subgraph S1["1. Magma App (PWA / Mobile | /app)"]
            APP["Client AI & Agent UI (0 GPU / 0 QVAC)\nTry Free 8GB, Plan Selector, Pass USDt, Fast/Deep"]
            K_CLI["WDK Key: CLIENT ONLY\n(ERC-4337 Safe Smart Account Gasless)"]
            APP --- K_CLI
        end

        subgraph S2["2. Magma Staking Portal (100% Browser | /stake)"]
            STK["Staker Dashboard (0 Installazione)\nMetriche Self-Bond, Uptime, Real Yield APY"]
            K_STK["WDK Key: STAKER ONLY\n(Browser WDK / Web3 Wallet)"]
            STK --- K_STK
        end

        subgraph S3["3. Magma Worker Desktop (.exe / .dmg / .AppImage | /worker)"]
            WKD["Desktop App + magma-worker + Auto-Updater\nnvidia-smi / AC, Policy HITL, Worker Vault"]
            K_WRK["WDK Key: WORKER ONLY\n(Keystore Locale Cifrato)"]
            WKD --- K_WRK
        end

        subgraph S4["4. Magma Trust Node (Docker H24 / Linux systemd ~15-25 MB | /operator)"]
            TNO["Operator Plan Studio + magma-trust-node (VPS 0 GPU)\nP2P Mesh, SWRR Fair Routing, Free-Tier Control"]
            K_OP["WDK Key: OPERATOR ONLY\n(Server Keystore / HSM)"]
            TNO --- K_OP
        end
    end

    subgraph OFFCHAIN["Layer 2 & 3 — Piano Off-Chain (0 TX / 0 Gas per Messaggio)"]
        TN_ENG["Trust Node H24 Router (Rust / Node.js)\nEIP-191 Heartbeats, SWRR Fair Routing, Free Anti-Self-Farming"]
        WK_ENG["Tether QVAC Engine (@qvac/sdk 0.24.0)\n11 Modelli Multi-Tier + QVAC Psy su GPU Locale"]
    end

    subgraph ONCHAIN["Layer 4 — Settlement & Trust Layer On-Chain (EVM L2 + USDt SafeERC20)"]
        ESC["MagmaComputeEscrow.sol (Solidity 0.8.24 | 23,893 B EIP-170)\n- Trust Networks & Self-Bond (>= 15% First-Loss)\n- Global 2:1 Solvency Cap & Per-Epoch Expiry Buckets\n- Kaizen Tasks & Pro-Rata CU Settlement\n- Worker Vault (Redeem / Restake / Auto-Stake)\n- Epoch Breakage & Per-Network Freemium Pool (70/30)"]
    end

    APP <-->|"Prompt cifrati & NDJSON Stream (0 Gas)"| TN_ENG
    TNO --- TN_ENG
    WKD --- WK_ENG
    TN_ENG <-->|"EIP-191 Heartbeat 5s, Holepunch Relay & Inferenza"| WK_ENG

    K_CLI -->|"subscribe(), topUpSubscription()\n(Zero-ETH Paymaster)"| ESC
    K_STK -->|"delegateStake(), claimStakerRewards()\nrequestUnbonding(), withdrawUnbonded()"| ESC
    K_WRK -->|"claimTask(), submitResult()\nredeem / restake / setWorkerAutoStake()"| ESC
    K_OP -->|"createSubscriptionPlan(), configureFreeTier()\ndispatchSubscriptionTask(), verifyAndSettleProRata()\nsettleEpochBreakage(), settleFreeTierPool()"| ESC
```

### 3.3 Stack Tecnologico Verificato (`v0.9.0-freemium-pool`)

1. **Workspace Rust Pure-`std` (`7` crate, `0` dipendenze Cargo esterne, `0` compiler warnings, `edition 2021`):**
   - `magma-core`: tipi di dominio puri e deterministici (`task.rs`, `tokenomics.rs`, `policy.rs`, `models.rs`, `subscription.rs`, `net_http.rs`, `p2p.rs`, `updater.rs`, **`freemium.rs`**). Compilazione istantanea, superficie di attacco supply-chain pari a zero (`46/46` unit test PASS).
   - `magma-telemetry`: acquisizione live GPU via `nvidia-smi` + alimentazione AC Windows via WMI `Win32_Battery`.
   - `magma-ledger`: adapter EVM allineato BIP-39 alle regole on-chain.
   - `magma-qvac`: trait `ComputeBackend` e client HTTP puro Rust verso il sidecar QVAC.
   - `magma-worker`, `magma-trust-node`, `magma-chat`: binari nativi a impronta minima (zero GC, pochi MB di RAM in background mentre la GPU esegue AI).
2. **Smart Contracts Solidity `0.8.24` (`via_ir = true`, `optimizer_runs = 1`, Foundry):**
   - `MagmaComputeEscrow.sol` (**`1,560` righe**, `~1,197` SLOC effettive, **`23,893 / 24,576 B` EIP-170** runtime bytecode con **`+683 B` headroom**, zero import esterni) con guard `nonReentrant`, **`SafeERC20` low-level** compatibile con il return vuoto non-standard di Tether USDt Mainnet, rotazione governance 2-step (`proposeGovernance` / `acceptGovernance`), cap globale `2:1`, bucket di scadenza giornalieri per breakage e pool freemium per-network (`20/20` Foundry test PASS, `512` fuzz runs standard + `1,000` extended fuzz).
3. **Runtime AI, Wallet & Web (`qvac-runtime`, Node.js `v22.23.5` firmato OpenJS):**
   - **`@qvac/sdk 0.24.0`** + **`@qvac/cli 0.19.0`**: catalogo multi-tier a **11 modelli** con **`Gemma 4 E4B`** (`GEMMA4_4B_MULTIMODAL_Q4_K_M`) come default Class M, famiglia verticale **Tether QVAC Psy** (`MedPsy 4B`, `TranslatePsy 4B`, `VisionPsy Nano 460M`), `Qwen 3.5 9B` / `Qwen 3 8B/4B/0.6B` con sottolivello dinamico **`Fast` (`/no_think`) vs `Deep Thinking` (`/think`)** in streaming NDJSON (`thinkingDelta` / `contentDelta`), e tier Workstation/Cluster (`Gemma 4 31B`, `Qwen 3.8 27B`, `Qwen 3.8 Flash-Next 177B MoE`) protetti da Anti-Model-Downgrade `HTTP 503`.
   - **`@tetherto/wdk-wallet-evm 1.0.0-beta.27`** + **`@tetherto/wdk-wallet-evm-erc-4337 1.0.0-beta.26`**: firma BIP-39 non-custodial, derivazione deterministica Safe Account `v0.3.0` (`EntryPoint v0.7` `0x0000000071727De22E5E9d8BAf0edAc6f37da032`), supporto Paymaster sponsored e ERC-20 USDt, configurazione fail-fast e feature flag dinamici caricati dal CMDB `workspace/CLIENT_CONFIG_MATRIX.yaml` (`13/13` suite Node.js PASS, `258/258` chiavi IT/EN + Landing Page bilingue live su [https://marcocerux.github.io/magma](https://marcocerux.github.io/magma)).

---

## 4. Protocollo Kaizen, Tokenomics & Formulazione Matematica

Tutta la contabilità finanziaria di Magma opera in interi senza segno a 6 decimali (**micro-USDt**, $1\,\text{USDt} = 10^6\,\mu\text{USDt}$, denominatore $\text{BPS} = 10{,}000$), eliminando errori di arrotondamento floating-point tra Rust (`magma-core::tokenomics`) e Solidity (`MagmaComputeEscrow.sol`).

### 4.1 Macchina a Stati del Cottimo Atomico (Kaizen Pull & Completion)

Il protocollo applica il principio Kaizen dell'atomicità: un worker viene pagato **esclusivamente** se prende formalmente in carico il task (`claimTask`), consegna `resultHash != 0x0` entro la `deadline` (`5 min <= leaseDuration <= 24 h`) e supera la verifica dell'Operatore. Il lavoro non richiesto o consegnato in ritardo viene rifiutato a livello di smart contract con **0 USDt di payout**.

```mermaid
stateDiagram-v2
    [*] --> Open: createTask / dispatchSubscriptionTask / dispatchBountyTask
    Open --> Cancelled: cancelOpenTask (100% refund a requester / pool / bounty)
    Open --> Claimed: claimTask (check approvedWorkers se tier != Open, fissa deadline)
    Claimed --> Open: reclaimExpiredTask (timestamp > deadline -> 0 payout, abandonedTasks++)
    Claimed --> Submitted: submitResult (solo t.worker, <= deadline, resultHash != 0)
    Submitted --> Settled: verifyAndSettle / verifyAndSettleProRata (solo operator)
    Submitted --> Slashed: slashForFraud (solo governance)
    Settled --> Slashed: slashForFraud (solo governance)
```

### 4.2 Calibrazione Prezzi di Mercato (`KZ-021a`), Metering CU & Operator Plan Studio (`KZ-018`)

Ogni richiesta consuma **Compute Units pesate** calcolate autoritativamente lato server (`computeCuCost` / `calculate_weighted_cu`) normalizzate a **`1 CU = 1,000 token-equivalents`** (`tokens_per_cu: 1000` nel CMDB) in funzione dei token reali generati da QVAC, del tipo di workload ($w_{\text{workload}}$) e della classe del modello ($m_{\text{class}}$):

$$\text{CU}_{\text{req}} = \max\!\left(1,\; \left\lceil \frac{T_{\text{tokens}} \cdot w_{\text{workload}} \cdot m_{\text{class}}}{1{,}000} \right\rceil\right)$$

dove:
- **Pesi Workload (`WorkloadKind`, bitmask on-chain):** `InteractiveChat = 1x`, `BatchInference = 4x`, `CodingAgent = 5x`, `Multimodal = 10x`, `LoraTraining = 20x`.
- **Moltiplicatori Classe Modello (`ModelClass`, parità 1:1 Rust/Node):** `Class S (EdgeFast, 2–4 GB) = 1x`, `Class M (LaptopGpu, 8–12 GB) = 4x`, `Class L (Workstation, 24–48 GB) = 12x`, `Class XL (ClusterSharded, 128+ GB) = 30x`.

Con la calibrazione di mercato **`KZ-021a`** i listini di riferimento raggiungono una competitività diretta rispetto alle migliori API serverless open-weight senza distorsione di arrotondamento sulle chat brevi:
- **Starter Pass (`10 USDt / 30gg`):** **`200,000 CU`** inclusi (**`50 µUSDt/CU`** = `$0.05 / 1k CU`), top-up overage **`$0.06 / 1k CU`**.
- **Heavy Forge (`250 USDt / 30gg`):** **`6,250,000 CU`** inclusi (`$0.04 / 1k CU`, sconto volume `20%`), top-up **`$0.045 / 1k CU`**.
- **Tariffe effettive per 1M token (Chat `1x` su Starter Pass):**
  - **`Class S (1x)`:** **`$0.05 / 1M` token**
  - **`Class M (4x)`:** **`$0.20 / 1M` token** (es. una chat tipica da `500` token consuma esattamente `2 CU = $0.00010` con `0%` distorsione)
  - **`Class L (12x)`:** **`$0.60 / 1M` token**
  - **`Class XL (30x)`:** **`$1.50 / 1M` token**

Tramite **Operator Plan Studio** (`KZ-018`) sulla superficie `/operator`, ogni Trust Network Operator pubblica, aggiorna e attiva/mette in pausa i propri listini direttamente on-chain (`createSubscriptionPlan`, `setSubscriptionPlanActive`) con preview live del costo per `1,000 CU`, mentre gli utenti su `/app` selezionano dinamicamente qualsiasi piano attivo prima dell'acquisto.

Alla chiusura di una sessione finanziata da abbonamento (`SubscriptionPool`), lo smart contract esegue `verifyAndSettleProRata(taskId, R_used)` liquidando **esclusivamente la frazione proporzionale alle CU effettivamente eseguite** e restituendo l'escrow residuo al `subscriptionPool` del Trust Network:

$$R_{\text{used}} = \left\lfloor P_{\text{pass}} \cdot \frac{\min(\text{CU}_{\text{used}}, \text{CU}_{\text{quota}})}{\text{CU}_{\text{quota}}} \right\rfloor, \qquad R_{\text{returned}} = R_{\text{escrow}} - R_{\text{used}}$$

*Esempio calibrato `v0.9.0`:* su un Pass Starter da $P_{\text{pass}} = 10.00\,\text{USDt}$ ($200{,}000\,\text{CU}$ $\Rightarrow 50\,\mu\text{USDt/CU}$), una sessione che consuma $20{,}000\,\text{CU}$ sblocca esattamente $R_{\text{used}} = 1.00\,\text{USDt}$ e rimette $9.00\,\text{USDt}$ al sicuro nel bucket di scadenza del `subscriptionPool` per il resto del mese.

### 4.3 Split Attivo (`80/9/8/3%`) & Contabilità O(1) Real Yield

Su ogni importo liquidato $R_{\text{used}}$, lo smart contract applica lo split configurato per il Trust Tier (`Open`: `85/6/6/3%`, `Verified`: `80/9/8/3%`, `Privacy`: `75/12/10/3%`, vincolo inviolabile $b_W \ge 5{,}000$ e $b_W + b_O + b_S + b_P = 10{,}000$ con $b_P = 300$; quando `FreeTierConfig.activeBps > 0` su volumi commerciali, la quota $b_{\text{free}}$ viene riservata in `freeTierPool` preservando intatto `PROTOCOL_BPS = 300` e il pavimento effettivo `workerBps >= 5000`, vedi Sezione 4.7):

$$P_W = \left\lfloor \frac{R_{\text{used}} \cdot b_W}{10{,}000} \right\rfloor, \quad P_O = \left\lfloor \frac{R_{\text{used}} \cdot b_O}{10{,}000} \right\rfloor, \quad P_S = \left\lfloor \frac{R_{\text{used}} \cdot b_S}{10{,}000} \right\rfloor, \quad P_P = R_{\text{used}} - P_W - P_O - P_S$$

La quota Staker $P_S$ viene ripartita pro-rata tra il *Self-Bond* dell'operatore ($S_{\text{self}}$) e lo stake delegato attivo ($S_{\text{del,act}}$) in complessità $O(1)$ tramite accumulatore `accRewardPerShare` scalato a $10^{18}$:

$$Y_{\text{self}} = \left\lfloor P_S \cdot \frac{S_{\text{self}}}{S_{\text{self}} + S_{\text{del,act}}} \right\rfloor, \qquad \Delta\text{accRewardPerShare} = \left\lfloor \frac{(P_S - Y_{\text{self}}) \cdot 10^{18}}{Q_{\text{active}}} \right\rfloor$$

### 4.4 Epoch Breakage di Fine Mese (`40% / 30% / 27% / 3%`)

A differenza del cloud AI centralizzato, in Magma la quota prepagata **effettivamente scaduta** e non consumata dagli abbonati ($B_{\text{epoch}} \le \text{expiredSubscriptionPool}$, protetta da `minBreakageInterval` e dai bucket per-epoca descritti in Sezione 4.6) viene ridistribuita trasparentemente on-chain tramite `settleEpochBreakage()` per premiare fedeltà dei worker, liquidità di garanzia e stabilità H24 (con opzionale quota `breakageBps` fino al `25%` destinabile al `freeTierPool` della rete):

$$B_W = 0.40 \cdot B_{\text{epoch}}, \qquad B_S = 0.30 \cdot B_{\text{epoch}}, \qquad B_O = 0.27 \cdot B_{\text{epoch}}, \qquad B_P = B_{\text{epoch}} - B_W - B_S - B_O$$

Il bonus $B_W$ viene ripartito fra i worker attivi $i \in \{1, \dots, n\}$ in proporzione alle Compute Units eseguite nell'epoca ($w_i$):

$$B_{W,i} = \left\lfloor B_W \cdot \frac{w_i}{\sum_{j=1}^{n} w_j} \right\rfloor$$

### 4.5 Worker Vault Zero-Gas & Auto-Stake Flywheel

Per azzerare l'overhead gas sui micro-settlement e garantire **resilienza anti-DoS da eventuali indirizzi blacklistati su Tether USDt**, la quota $P_W$, i bonus breakage $B_{W,i}$ e i payout del `freeTierPool` non eseguono trasferimenti ERC-20 in loop, ma vengono instradati in pull-pattern dalla funzione `_creditWorkerOrAutoStake`:
- **Modalità Vault (`workerAutoStake == false`):** accumula USDt in `workerVaultBalance[networkId][worker]`. Il Worker può incassare in blocco quando desidera con una sola TX (`redeemWorkerEarnings`) oppure convertire manualmente in stake (`restakeWorkerEarnings`).
- **Modalità Auto-Stake Flywheel (`workerAutoStake == true`):** se il ratio di Self-Bond dell'operatore resta soddisfatto, i guadagni del Worker vengono **automaticamente compoundati in Delegated Stake**, trasformando anche un laptop consumer 8 GB in uno Staker che guadagna Real Yield aggiuntivo (`8%` attivo + `30%` breakage).

### 4.6 Mainnet Solvency Hardening (`KZ-019`): Cap Globale `2:1`, Bucket Per-Epoca, First-Loss Slashing & Bounty Auto-Tapering

Ogni Trust Network è governato da invarianti crittografici ed economici inviolabili on-chain e testati via Foundry fuzzing (`512` run standard + `1,000` extended fuzz):

1. **Skin-in-the-Game Operatore (Self-Bond minimo `15%`):**
   $$S_{\text{self}} \ge 0.15 \cdot (S_{\text{self}} + S_{\text{delegated}})$$
2. **Cap Globale di Sovra-Collateralizzazione `2:1` (Passività Totali `<= 50%` dello Stake):**
   In `v0.8.0+`, il vincolo di solvibilità `2:1` non copre soltanto i task aperti ma l'intera somma delle passività custodite (`subscriptionPool + activeEscrowVolume`), applicato rigorosamente su `subscribe()`, `topUpSubscription()`, `createTask()`, `requestUnbonding()` e `withdrawUnbonded()`:
   $$V_{\text{subPool}} + V_{\text{escrow,active}} \le 0.50 \cdot (S_{\text{self}} + S_{\text{delegated}})$$
3. **Per-Epoch Expiry Breakage Buckets (Protezione Matematica degli Abbonati Attivi):**
   Ogni deposito in `subscriptionPool` viene tracciato in bucket giornalieri (`SUBSCRIPTION_EPOCH_SECS = 1 days`) con arrotondamento per eccesso (`expiryEpoch = ceil(expiresAt / 1 days)`), garantendo gli invarianti:
   $$\sum_{e} \text{epochSubscriptionPool}[e] = V_{\text{subPool}}, \qquad \text{expiredSubscriptionPool} + \text{unexpiredSubscriptionPool} = V_{\text{subPool}}$$
   `settleEpochBreakage()` può prelevare **esclusivamente** da `expiredSubscriptionPool` (`block.timestamp >= expiryEpoch * 1 days`): è matematicamente impossibile liquidare breakage prima della scadenza reale dei Pass attivi, indipendentemente da `minBreakageInterval`.
4. **First-Loss Slashing Cascade & Unbonding 7 Giorni:**
   Dato un danno accertato $D$ (`slashForFraud(taskId, extraPenalty)`), lo slashing colpisce **prima integralmente il Self-Bond dell'operatore** e **solo per l'eccedenza** intacca il capitale degli staker delegati (incluse le quote in unbonding durante i `7 days` di lock):
   $$\text{Slash}_{\text{self}} = \min(D, S_{\text{self}}), \qquad \text{Slash}_{\text{del}} = \min\big(D - \text{Slash}_{\text{self}},\; S_{\text{delegated}}\big)$$
5. **Ecosystem Bounty Vault con Auto-Tapering:** sponsor (fondazioni open-source, ecosistema Tether o partner AI) finanziano `fundBountyVault()` per iniettare *cottimi utili reali* (dataset sintetici, LoRA open-source, Coding Bounties) vincolati a `dailyCap`, `minNetworkStake` e **auto-tapering automatico**:
   $$\text{Bounty Dispatch Consentito} \iff V_{\text{commercial,day}} < V_{\text{autoTaperLimit}} \;\land\; \text{spentToday} + R \le \text{dailyCap}$$
   Non appena la domanda commerciale organica sostiene la rete, i sussidi si arrestano automaticamente a livello di smart contract.

### 4.7 Freemium Unified Network (`KZ-021b` / Option A+): Crescita Zero-CAC Senza Token Speculativi

Per abbattere il Costo di Acquisizione Cliente (CAC) senza emettere token inflazionistici né creare deficit, `v0.9.0-freemium-pool` trasforma i laptop consumer da **8 GB VRAM (`Class S/M`)** nel motore di acquisizione organica della rete: su `/app` qualsiasi nuovo utente può avviare istantaneamente **`Try Free (8 GB Network)`** a **`0 USDt`** (nessun wallet richiesto al primo turno, fair-use rate-limit **`20 req/ora`**, **`max 512` token**, solo modelli `Class S/M`), con upgrade contestuale 1-click ai Pass Pro per sbloccare `Class L/XL`, contesto esteso e priorità.

1. **Architettura On-Chain Isolata (`freeTierPool[networkId]` + `FreeTierConfig` 1-slot):**
   Ogni Trust Network possiede un pool separato e non-collaterale `freeTierPool[networkId]` governato dalla struct packed a singolo slot `FreeTierConfig`:
   - `activeBps` (`0–1000`, ossia **`0%–10%`** sui task commerciali `DirectClient` / `SubscriptionPool`; **`EcosystemBounty` rigorosamente escluso**);
   - `breakageBps` (`0–2500`, ossia **`0%–25%`** sul breakage scaduto);
   - **Invarianti duri on-chain:** `PROTOCOL_BPS = 3%` resta intatto, la quota effettiva del Worker commerciale non può mai scendere sotto il `50%` ($\text{workerBps} \cdot (9700 - \text{activeBps}) / 9700 \ge 5000$), e il pool è sponsorizzabile dall'esterno via `fundFreeTierPool()` senza alterare `subscriptionPool`, `totalNetworkStake` o il cap `2:1`.
2. **Settlement On-Chain `70%` Compute + `30%` Conversion Attribution (`settleFreeTierPool`):**
   L'operatore regola periodicamente `freeTierPool[networkId]` (rispettando il cooldown `max(cfg.minSettlementInterval, globalMinFreeSettlementInterval)`, `MAX_SETTLEMENT_WORKERS = 100`, `epochProofRoot != bytes32(0)`):
   $$F_{\text{compute}} = 0.70 \cdot A_{\text{free}}, \qquad F_{\text{conversion}} = A_{\text{free}} - F_{\text{compute}} = 0.30 \cdot A_{\text{free}}$$
   - **`70%` CU Free verificate pro-rata:** remunera i laptop 8 GB che hanno servito sessioni Free verificate.
   - **`30%` Conversion Attribution Bonus (`Free -> Pro`):** premia i worker che hanno convertito utenti Free in abbonati paganti. Tutti i crediti transitano via pull-pattern `_creditWorkerOrAutoStake` (Worker Vault / Auto-Stake).
3. **Difese Crittografiche Anti-Self-Farming & Anti-Self-Referral (`crates/magma-core/src/freemium.rs`):**
   - **Selezione Worker Non-Pilotabile:** routing HMAC-SHA256 con segreto server a rotazione; l'header/parametro `preferred_worker` viene **rigettato esplicitamente**; esclusione automatica di peer sulla stessa **subnet `/24`** o con **`hardware_fingerprint` duplicato**.
   - **Attribuzione Zero-PII & Limite Anti-Wash:** cookie firmato `HttpOnly` con TTL **`7 giorni`** privo di IP/wallet/PII, cap del bonus di conversione **`<= 5%` del prezzo del Pass** (garantendo valore atteso negativo per auto-acquisti fittizi), esclusione `subscriber == worker` e **deduplica wallet a `90 giorni`**. Zero deficit contabile, zero token speculativi.

---

## 5. Sicurezza Hardware, Multi-Worker P2P & Difesa Anti-Sybil

La decentralizzazione del calcolo AI su hardware eterogeneo richiede difese profonde a livello di silicio, rete P2P, routing equo e distribuzione del software.

### 5.1 Hardware Passport Auto-Discovery, Anti-Model-Downgrade & HITL Thermal Guard

All'avvio e ogni 5 secondi in modalità daemon, il Worker legge direttamente l'hardware (`nvidia-smi --query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu` + stato alimentazione AC) e genera un **`CapabilityProfile`** automatico:
- **Margine VRAM di sicurezza (`+15%`):** un modello è dichiarato idoneo solo se $\text{VRAM}_{\text{free}} \ge \lceil 1.15 \cdot \text{VRAM}_{\text{model}} \rceil$. Se l'utente apre un gioco o un editor 3D occupando VRAM, il nodo declassa dinamicamente il proprio annuncio al battito successivo.
- **HITL Thermal Guard (`HitlPolicy`):** pre-flight rifiuta automaticamente offerte se il PC è a batteria (`require_ac_power = true`), se $T_{\text{GPU}} > 74^\circ\text{C}$ (soglia di partenza Rust HITL; $78^\circ\text{C}$ filtro routing live), se la durata stimata supera l'85% della deadline, o se il compenso orario è sotto la soglia utente. Sotto i 30 min stimati avviene `AutoAccept`; sopra i 30 min scatta il consenso umano esplicito (`AskHuman`).
- **Blocco Anti-Model-Downgrade (`HTTP 503`):** se un utente richiede un modello `Class L` (es. `GEMMA4_31B`, 21+ GB VRAM) e nessun worker online soddisfa il requisito hardware, il Trust Node **rifiuta esplicitamente la richiesta con `HTTP 503`** invece di declassarla silenziosamente su un modello `Class S/M`.

### 5.2 Heartbeat Firmati EIP-191, Weighted Fair Routing (`KZ-020`) & Holepunch Blind Relay

In `crates/magma-core/src/p2p.rs` e `qvac-runtime/p2p-mesh.mjs`, ogni Worker autentica la propria identità e telemetria tramite firma **EIP-191 (`personal_sign`)** con la propria chiave WDK sul formato canonico identico byte-per-byte tra Rust e Node.js:

```text
magma-hb:v1|{worker_lower}|{endpoint}|{gpu}|{vram_free_mib}|{temp_c}|{ac_power}|{tok_per_sec}|{models_csv}|{timestamp_secs}|{nonce}|{transport_mode}
```

- **Protezione Anti-Replay:** finestra di skew temporale massima `MAX_HEARTBEAT_SKEW_SECS = 120s`, controllo **nonce strettamente monotono** per worker e TTL peer di `180s`.
- **Weighted Fair Routing Deterministico (`KZ-020`, parità `< 1e-9` Rust/Node):** per impedire che una singola GPU più veloce monopolizzi il 100% del traffico causando *starvation* ai worker minori, la selezione su traffico pagato utilizza **Smooth Weighted Round-Robin (SWRR)** combinato con tre moltiplicatori deterministici:
  1. **Load-Aware Capacity Guard:** ammette esclusivamente worker sani con `active_jobs < max_concurrent_jobs`, scalando dinamicamente il peso in base agli slot liberi.
  2. **Warm-VRAM Affinity (`1.5x`):** premia con un moltiplicatore `1.5x` i peer che hanno già caricato in VRAM il modello richiesto, riducendo la latenza di cold-load.
  3. **Sub-Linear Stake Boost (Zero Monopolizzazione, Zero Starvation):** premia l'allineamento di lungo periodo (*Auto-Stake*) in modo strettamente sub-lineare e limitato a `2.0x`:
     $$M_{\text{stake}}(S) = \min\!\left(2.0,\; 1 + 0.25 \cdot \ln\!\left(1 + \frac{S_{\text{worker}}}{100}\right)\right)$$
  In caso di surriscaldamento (`> 78°C`), scadenza TTL o disconnessione, il Trust Node ruota automaticamente la richiesta sul worker sano successivo della stessa `ModelClass`.
- **Astrazione Trasporto NAT-Friendly (`TransportKind`):** supporta `direct-http` (LAN/endpoint pubblici) e **`holepunch-relay`** (`relay_url`, `peer_id`) per connessioni outbound-only di PC domestici dietro NAT/firewall senza port-forwarding manuale.

### 5.3 Anti-Sybil Telemetry & Spot-Check Deterministico

Per impedire attacchi Sybil e frodi di modello nella rete distribuita, `PeerRegistry` applica due livelli di verifica continua:
1. **Anti-Sybil Hardware Validation:** scarta istantaneamente telemetria fisicamente impossibile (`vram_free_mib > vram_total_mib`, throughput superiore a `MAX_PLAUSIBLE_TOK_PER_SEC = 2000.0 tok/s` per nodo consumer) e rileva **`hardware_fingerprint` duplicati su indirizzi wallet differenti**, bloccando il moltiplicarsi fittizio della stessa GPU su più identità.
2. **Spot-Check Deterministico & Hook `slashForFraud()`:** il Trust Node può inviare challenge deterministiche sul modello dichiarato; un fallimento pone immediatamente il Worker nello stato **`Quarantined`** (rimuovendolo dal routing) e marca il flag **`slash_candidate`** per l'innesco della procedura on-chain `slashForFraud()`.

### 5.4 Supply-Chain Security: CI/CD Firmato & Auto-Updater Atomico con Rollback

La distribuzione dei binari nativi `Magma Worker Desktop` e `Magma Trust Node` utilizza una pipeline blindata (`.github/workflows/release.yml`, `scripts/package-release.ps1`, `crates/magma-core/src/updater.rs`, `qvac-runtime/release-updater.mjs`):
- **Firma Authenticode EV/OV (hook CI Windows)** per eliminare falsi positivi antivirus sui binari Rust nativi.
- **Manifest di Release firmato EIP-191 + `SHA256SUMS`:** formato canonico identico tra Rust e Node.js:
  ```text
  magma-release:v1|{version}|{channel}|{platform}|{artifact_name}|{sha256_lower}|{url}
  ```
- **Protezione Anti-Downgrade SemVer & Swap Atomico con Rollback:** l'auto-updater rifiuta versioni uguali o inferiori, verifica sia la firma EIP-191 sia il digest SHA-256 a 64 caratteri hex, ed esegue la sostituzione atomica del binario con **rollback automatico** al binario precedente qualora il self-check post-aggiornamento fallisca.

---

## 6. Strategia Agent Harness & Ecosistema Developer

Se il 2023–2025 è stato l'era della chat umana occasionale, **il 2026+ è l'era degli Agent Harness autonomi**: loop multi-step di coding, refactoring, analisi di repository, ricerca documentale e esecuzione strumenti (*tool-use*) che consumano **10x–100x più token** rispetto alla chat conversazionale.

Gli Agent Harness rappresentano il **motore naturale della North Star Metric di Magma (*Weekly Settled Verified CU*)**: generano blocchi computazionali strutturati, ripetibili e perfettamente compatibili con l'economia a Cottimo Kaizen e settlement pro-rata in USDt. Per catturare questa domanda senza creare frizione per gli sviluppatori, Magma persegue una strategia a **due binari complementari**.

### 6.1 Track A — Modello Duale di Integrazione Harness: OpenAI Drop-In & Google Antigravity MCP Plugin

Nessuno sviluppatore vuole riscrivere il proprio workflow agentico per adottare un nuovo layer compute. Tuttavia, non tutti gli Agent Harness operano allo stesso modo: alcuni consentono di sostituire integralmente il backend LLM, mentre gli IDE agentici di frontiera usano un proprio modello orchestratore cloud ed estendono le capacità tramite **MCP (Model Context Protocol)** e **Plugin nativi**. Per coprire con rigore ingegneristico l'intero ecosistema, Magma implementa **due pattern architetturali complementari**:

#### Pattern A — LLM Provider Drop-In (`/v1/models`, `/v1/chat/completions`)
Progettato per harness *open-provider* (**Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose**), dove Magma **sostituisce al 100% il provider LLM cloud** tramite `qvac-runtime/openai-bridge.mjs` esposto da `qvac-runtime/magma-console-server.mjs`:
- **Piena compatibilità OpenAI Wire Format:** `GET /v1/models` e `POST /v1/chat/completions` con supporto sia **SSE streaming (`stream: true`)** sia risposta JSON sincrona (`stream: false`).
- **Reasoning Control & Anti-Downgrade:** mappatura diretta di `reasoning_effort` sul sottolivello nativo Qwen 3 (`Fast /no_think` vs `Deep /think`), guardia rigorosa **Anti-Model-Downgrade (`HTTP 503`)** se la GPU non soddisfa i requisiti VRAM del modello richiesto, e metering CU autoritativo server-side calibrato a `50 µUSDt/CU`.
- **Ricevute Trasparenti in Header HTTP (`X-Magma-*`):** ogni risposta espone i metadati verificabili di sessione e consumo (`X-Magma-Task-Id`, `X-Magma-Worker-Class`, `X-Magma-CU-Used`, `X-Magma-Result-Hash`), permettendo integrazione in **1 riga di configurazione (`base_url`)** e pagamento pro-rata in USDt senza carte di credito aziendali né vendor lock-in.

#### Pattern B — Decentralized GPU Compute Offloading via MCP & Google Antigravity Plugin (`plugins/magma-compute/`)
Progettato per IDE agentici di frontiera come **Google Antigravity** (dove il modello orchestratore principale resta il frontier model cloud di Antigravity) nonché **Claude Code** e **Cursor**: anziché forzare la sostituzione del cervello orchestratore, Magma agisce come **co-processore GPU decentralizzato e verificabile** on-demand:
- **Plugin Nativo Google Antigravity (`plugins/magma-compute/`):** auto-scoperto dal workspace tramite **`.agents/plugins.json`**, integra le capability di Magma direttamente nel catalogo tool dell'agente senza setup manuali complessi.
- **Dual-Transport MCP Server:**
  1. **Streamable HTTP (`POST /mcp`, specifica MCP `2025-03-26`):** esposto direttamente sul server Magma / Trust Node per connessione immediata anche verso nodi VPS remoti H24 senza processi locali aggiuntivi.
  2. **Stdio Locale (`qvac-runtime/magma-mcp-server.mjs`):** trasporto JSON-RPC su standard I/O per client desktop locali, IDE e pipeline CLI.
- **5 Tool MCP Nativi Esposti all'Agente:**
  1. `magma_get_network_status` — legge salute della Trust Network, peer P2P online, stake collateralizzato e profilo attivo.
  2. `magma_list_models` — espone catalogo modelli, moltiplicatori CU, VRAM richiesta ed eligibilità hardware live (Anti-Downgrade).
  3. `magma_run_inference` — delega inferenze private, analisi batch o sottotask GPU alla Trust Network con controllo `Fast / Deep Thinking` e accounting CU pro-rata.
  4. `magma_check_balances_and_vault` — ispeziona saldi on-chain USDt, `subscriptionPool` e `Worker Vault` tramite Tether WDK.
  5. `magma_run_spot_check` — esegue verifica deterministica Anti-Downgrade / Anti-Sybil sullo stato dei worker della rete.

L'agente Google Antigravity orchestra così il ragionamento architetturale ad alto livello e delega in autonomia inferenze private, elaborazioni batch, verifiche Anti-Sybil e job GPU su una Magma Trust Network, regolando il consumo pro-rata in USDt tramite Tether WDK.

### 6.2 Track B — `Magma Kaizen Harness` Nativo (Auto-Evolving Open-Source Compute)

Oltre a servire harness terzi, Magma introduce la specifica del **`Magma Kaizen Harness`**: un runtime agentico open-source progettato *nativamente* intorno al Cottimo Atomico Kaizen e alla verifica deterministica.

Nel calcolo AI generico, verificare la qualità di un testo libero è soggettivo. Nel **Software Engineering & Formal Verification**, invece, la verifica è **oggettiva e deterministica**: il codice compila oppure no; `cargo test`, `forge test` e `pytest` passano al 100% oppure falliscono; il linter e lo scanner di sicurezza emettono exit code `0` oppure bloccano la consegna.

```mermaid
flowchart LR
    SPEC["1. Issue / Task Spec\n(Git Commit Base + Acceptance Tests\n+ specHash + Escrow USDt)"]
    EXEC["2. Multi-Step QVAC Execution\n(Magma Kaizen Harness su Worker GPU\nEdit, Tool-Use, Deep Thinking Loop)"]
    SAND["3. Deterministic QA Sandbox\n(Isolata: cargo test / forge test /\npytest / Secret & Lint Gate)"]
    PROOF["4. Cryptographic Proof Bundle\n(Git Patch Diff + Test Transcript\n+ resultHash = keccak256)"]
    SETTLE["5. Atomic USDt Settlement\n(verifyAndSettle / Pro-Rata\n80% Worker / 9% Op / 8% St / 3% Pr)"]

    SPEC -->|"claimTask() + Lease"| EXEC
    EXEC -->|"Patch Candidata"| SAND
    SAND -->|"FAIL (retry entro lease)"| EXEC
    SAND -->|"PASS 100%"| PROOF
    PROOF -->|"submitResult(taskId, resultHash)"| SETTLE
```

#### L'Effetto Volano: Open-Source che Finanzia Sé Stesso
Collegando il **`Magma Kaizen Harness`** all'**Ecosystem Bounty Vault** di `MagmaComputeEscrow.sol`, Magma abilita un nuovo paradigma per l'intero software open-source:
- maintainer di progetti Rust, Solidity, Python o AI (incluso lo stesso protocollo Magma!) pubblicano **Coding Bounties** con suite di test deterministiche e ricompensa bloccata in USDt;
- Worker GPU decentralizzati eseguono il `Magma Kaizen Harness` in autonomia durante le ore di inattività, iterando contro la sandbox finché i test non diventano verdi;
- solo al superamento verificabile della suite di test e della review crittografica viene firmato `submitResult()` e rilasciato il pagamento atomico in USDt (**0 payout** per PR rotte o spam).

In questo modo l'**Ecosystem Bounty Vault** non genera mai lavoro inutile: trasforma il bootstrap della rete in **bug fix reali, test di regressione, benchmark QVAC e moduli open-source verificati**.

---

## 7. Stato di Esecuzione Verificato (`v0.9.0-freemium-pool`, Audit-Ready)

Magma rifiuta la cultura dei whitepaper puramente speculativi. Ogni componente core descritto in questo documento — inclusi **Market Pricing Calibration (`KZ-021a`)**, **Operator Plan Studio (`KZ-018`)**, **Mainnet Solvency Hardening (`KZ-019`)**, **Weighted Fair Routing SWRR (`KZ-020`)**, **Freemium Unified Network (`KZ-021b`)**, catalogo multi-tier a 11 modelli con **Tether QVAC Psy**, Gateway OpenAI `/v1/*`, Dual-Transport MCP Server, Plugin nativo Google Antigravity, Landing Page bilingue live ([https://marcocerux.github.io/magma](https://marcocerux.github.io/magma)) e CI pubblica GitHub Actions su [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma) — è costruito, versionato su Git, certificato dal gate automatico `scripts/qa-regression.ps1` e deployato live su due testnet EVM.

### 7.1 Metriche di Qualità & Governance Certificate (`v0.9.0-freemium-pool`)

| Indicatore Verificato | Valore Reale (`v0.9.0-freemium-pool`) | Sorgente di Verifica |
| :--- | :---: | :--- |
| **Suite Unit Test Rust (pure-`std`, 0 dep, 0 warnings)** | **`46 / 46` PASS** | `cargo test --workspace` (incluso `freemium.rs`) + CI (`rust`) |
| **Suite Smart Contract Foundry (`solc 0.8.24`, `via_ir`)** | **`20 / 20` PASS (`512` + `1,000` fuzz)** | `forge test` (`optimizer_runs = 1`) + CI (`solidity`) |
| **Footprint Bytecode EIP-170 (`MagmaComputeEscrow.sol`)** | **`23,893 / 24,576 B` (`+683 B` headroom)** | `1,560` righe (`~1,197` SLOC), `docs/AUDIT-PACK-v0.9.0.md` |
| **Suite Runtime Node.js (WDK, P2P, SWRR, MCP, Pricing, Freemium)** | **`13 / 13` PASS** | `scripts/qa-regression.ps1` + CI (`node-and-harness`) |
| **Catalogo Modelli Multi-Tier + Tether QVAC Psy** | **`11` modelli (`Class S/M/L/XL`)** | `Gemma 4 E4B` default + `MedPsy` / `TranslatePsy` / `VisionPsy` → `Qwen 3.8 177B` |
| **Localizzazione Bilingue `IT` / `EN` & Landing Page** | **`258 / 258` chiavi + Landing live** | `web/locales/{it,en}.json` + [marcocerux.github.io/magma](https://marcocerux.github.io/magma) |
| **Kaizen Card Completate (PDCA)** | **`22+` (`KZ-001` → `KZ-023`)** | `workspace/LIVING_ROADMAP.md` & `workspace/KAIZEN_BOARD.md` |
| **Segreti / Chiavi Private Hardcoded nel Runtime** | **`0` (Secret Scanner PASS)** | `scripts/qa-regression.ps1` + CI (`security-hygiene`) |
| **Onboarding Guidato Worker Pilota** | **`< 3 minuti`** | `scripts/onboard-worker.ps1`, `scripts/onboard-worker.sh` |

### 7.2 Deploy Pubblici Live & Transazioni Verificate On-Chain

| Rete EVM | Chain ID | Contratto / Artefatto | Indirizzo / TX Hash Reale Verificato | Note Operative |
| :--- | :---: | :--- | :--- | :--- |
| **Arbitrum Sepolia (L2)** | `421614` | `MockUSDT` (6 dec) | `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78` | Deploy L2 `v0.9.0-freemium-pool` completo |
| **Arbitrum Sepolia (L2)** | `421614` | `MagmaComputeEscrow (v0.9.0)` | `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D` | Costo gas totale intero deploy: **`0.00065 ETH`** (`23,893 B` EIP-170) |
| **Arbitrum Sepolia (L2)** | `421614` | `configureFreeTier(3%, 10%)` TX | `0xa1f18cec2ccc826e3389b413a453b147b811fb4fb2dd137835f0f79983b2d459` | Attivazione on-chain `FreeTierConfig` (`activeBps=300`, `breakageBps=1000`) |
| **Arbitrum Sepolia (L2)** | `421614` | `verifyAndSettleProRata` TX (`v0.9.0`) | `0x1abd7ad858f9e2455c3271baac5a06f49ddf9f4c018da90edd1181d0d7b13684` | **`freeTierPool = 0.030000 mUSDt`** (3%), **`Worker Vault = 0.775257 mUSDt`** |
| **Arbitrum Sepolia (L2)** | `421614` | Safe ERC-4337 Account `#0` | `0x9611551F9c3eB30e8DB1b41ADD1e855ec1E3dE9e` | `SafeAccountV0_3_0` / EntryPoint v0.7 + Candide Paymaster V3 (`0x8b1f6cb5...`) |
| **Ethereum Sepolia (L1)** | `11155111` | `MockUSDT` (6 dec) | `0x73d0b93c58657c6013ccaa5b0dfc456ba3965945` | Deployato con `DeployTestnetMagma.s.sol` |
| **Ethereum Sepolia (L1)** | `11155111` | `MagmaComputeEscrow` | `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4` | SafeERC20 + Governance 2-step + Breakage Guard |
| **Ethereum Sepolia (L1)** | `11155111` | 1° E2E Pro-Rata Settle TX | `0x092632a32789c1052e0f0a1c688439a7ff48852fea537a2bccdb2718823624f4` | `6/6` TX Tether WDK BIP-39 verificate |

---

## 8. Roadmap verso Mainnet L2 & Call for Open-Source Builders

### 8.1 Roadmap Sintetica di Evoluzione

| Fase | Milestone | Obiettivi Chiave & Soglie di Uscita |
| :--- | :--- | :--- |
| **Completato ✅** | **`v0.1.0-mvp` → `v0.9.0-freemium-pool`** (`RM-01` → `RM-07.11`) | Core Rust pure-`std` (`46/46`, 0 warnings), `MagmaComputeEscrow.sol` SafeERC20 + Global `2:1` Solvency + Per-Epoch Expiry Buckets + Freemium Pool (`20/20` Foundry + `1,000` extended fuzz, `23,893 B` EIP-170), 4 Superfici isolate (`258/258` IT/EN) + Landing Page bilingue live, Tether WDK BIP-39 + ERC-4337 Safe Accounts, EIP-191 P2P + SWRR Fair Routing + Anti-Sybil + Spot-Check, **Operator Plan Studio**, **Market Pricing Calibration (`$0.05–$1.50/1M`)**, **Freemium Unified Network (`Try Free 8 GB` + 70/30 settlement)**, OpenAI `/v1/*` Gateway + Dual-Transport MCP + Google Antigravity Plugin, catalogo 11 modelli + **Tether QVAC Psy**, deploy live `v0.9.0` su Arbitrum Sepolia (`421614`) e congelamento completo **`docs/AUDIT-PACK-v0.9.0.md`**. |
| **NOW** | **`RM-08` — External Security Audit & `RM-06` External Pilot** | Audit indipendente di `MagmaComputeEscrow.sol` guidato da **`docs/AUDIT-PACK-v0.9.0.md`** (invarianti `INV-01..INV-10`, governance Gnosis Safe multisig + Timelock), attivazione Paymaster Gasless sponsorizzato `0 ETH` su Arbitrum Sepolia, onboarding dei primi **5–10 Worker/Client/Staker indipendenti** (`< 3 min`) e validazione sul campo della North Star Metric (`>= 1.000.000 CU/settimana`). |
| **NEXT** | **L2 Mainnet Launch (`USDt / USDT0`)** | Chiusura finding audit `RM-08`, migrazione del ledger Rust a RPC nativo `alloy`, deploy Mainnet L2 (Arbitrum / USDT0) con **Ecosystem Bounty Vault** in auto-tapering, **Freemium Unified Network** live e apertura della Directory pubblica delle Trust Networks. |
| **LATER** | **Class L/XL, `Magma Kaizen Harness` & Privacy Pools TEE** | Modelli Workstation/Cluster (`31B–304B`, `12x–30x CU`), **`Magma Kaizen Harness`** nativo per Coding Bounties auto-sostenibili, e **Privacy Pool Tier 2** con Trusted Execution Environments (NVIDIA Confidential Computing / Intel TDX) e verifica crittografica privacy-preserving. |

### 8.2 Call for Open-Source Builders & Founding Network Operators (`Apache-2.0`)

Magma è costruito per diventare un'infrastruttura pubblica, neutrale e di proprietà della sua community tecnica. Cerchiamo **quattro profili ad alto impatto** pronti a costruire fin dal Giorno 1:

1. **Core Rust, P2P & Cryptography Engineers:** per evolvere il trasporto nativo Holepunch/Hyperswarm in `magma-core::p2p`, portare `magma-ledger` su RPC nativo `alloy` con parità V2 completa, e rafforzare gli spot-check deterministici su logprobs/seed.
2. **Agent Harness & MCP Ecosystem Builders:** per estendere il **Drop-In OpenAI/MCP Compute Bridge** verso nuovi framework agentici e progettare la sandbox deterministica del **`Magma Kaizen Harness`**.
3. **Founding Trust Network Operators (H24):** operatori tecnici che vogliono lanciare le prime Trust Network indipendenti via Docker su VPS Linux (zero GPU richiesta), testare piani specializzati in **Operator Plan Studio** (*Consumer Chat & Code*, *Heavy Forge Batch/LoRA* e *Freemium Growth Pool*) e prepararsi all'apertura in Mainnet L2.
4. **Genesis Pilot Workers (GPU Owners):** possessori di GPU NVIDIA/workstation (inclusi laptop 8 GB per la rete Freemium) che desiderano testare l'onboarding `< 3 minuti`, validare telemetria termica/HITL sul campo e contribuire al tuning dei profili hardware `Class S/M/L`.

### 8.3 Quickstart Tecnico per Contribuire (Giorno 1)

```powershell
# 1. Clona il repository e verifica l'intera suite QA (Rust 46/46 + Foundry 20/20 + Node 13/13 + i18n 258/258)
git clone https://github.com/MarcoCerux/magma.git && cd magma
powershell -ExecutionPolicy Bypass -File scripts/qa-regression.ps1

# 2. Avvia l'ambiente completo locale (Anvil EVM + 4 Superfici /app, /stake, /worker, /operator + QVAC)
powershell -ExecutionPolicy Bypass -File scripts/start-magma.ps1

# 3. Oppure avvia direttamente su L2 Arbitrum Sepolia (421614) con Tether WDK
powershell -ExecutionPolicy Bypass -File scripts/start-arbitrum-sepolia.ps1

# 4. Onboarding guidato Worker Pilota (< 3 minuti) — Windows / Linux
powershell -ExecutionPolicy Bypass -File scripts/onboard-worker.ps1
# bash scripts/onboard-worker.sh

# 5. Avvia un Trust Network Node H24 su VPS Linux (senza GPU)
docker compose -f docker-compose.operator.yml up -d
```

Per approfondimenti tecnici e di audit, consulta:
- `docs/AUDIT-PACK-v0.9.0.md` — Pacchetto di freeze `v0.9.0` pronto per l'External Security Audit (`RM-08`, matrice `INV-01..INV-10`, SHA-256 e superficie ABI).
- `workspace/ARCHITECTURE.md` — Audit architetturale e contratti API/ABI completi.
- `docs/OPERATOR-VPS-GUIDE.md` — Guida produzione per Founding Trust Network Operators H24.
- `docs/WORKER-PILOT-ONBOARDING.md` — Guida onboarding Worker `< 3 min` e verifica firme.
- `workspace/USER_JOURNEYS.md` — Flussi UX 3-sided e design Zero-Friction.
- [https://marcocerux.github.io/magma](https://marcocerux.github.io/magma) — Landing Page pubblica bilingue live.

---

*Magma Protocol — Apache-2.0 Open Source. Zero token speculativi. 100% USDt. Freedom Compute.*
