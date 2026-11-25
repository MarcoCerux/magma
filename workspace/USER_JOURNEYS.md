# Magma (`magma.crypto`) — End-to-End User Journeys & UX Service Design

- **Documento:** Strategia UX, Jobs-To-Be-Done (JTBD) & Flussi End-to-End dell'Ecosistema a 3 Lati
- **Versione Protocollo di Riferimento:** `v0.2.0-beta` (`MagmaComputeEscrow.sol` + `Tether QVAC` + `Tether WDK`) + Target `RM-04` / `RM-05`
- **Data:** 2026-11-24
- **Fonti Architetturali Vincolanti:** `workspace/ARCHITECTURE.md`, `docs/RFC-001-magma-protocol.md`, `contracts/MagmaComputeEscrow.sol`, `workspace/LIVING_ROADMAP.md`

> [!IMPORTANT]
> **Confine Architetturale Reale (Off-Chain vs On-Chain):** Magma non esegue mai inferenza AI né micro-transazioni per singolo messaggio su blockchain. Tutto il calcolo AI, lo streaming token, la telemetria hardware/HITL e il routing P2P girano **off-chain** (Tether QVAC + Holepunch P2P + `magma-trust-node` + `magma-worker`). Lo smart contract **`MagmaComputeEscrow.sol`** (EVM + USDt) gestisce esclusivamente garanzie economiche (Self-Bond, Delegated Stake), custody dei Pass (`subscriptionPool`), lifecycle del cottimo (`Open -> Claimed -> Submitted -> Settled/Slashed`), liquidazione pro-rata CU, Worker Vault e Breakage mensile.

---

## 1. Executive Map — L'Ecosistema a 3 Lati

Magma connette **tre lati operativi** (Domanda Mobile/App, Garanti/Operatori di Trust Network, Offerta GPU Compute Workers) più un **quarto ruolo di capitale** (Delegated USDt Stakers), coordinati da uno smart contract non-custodial in **USDt** compatibile con **Tether WDK**.

```mermaid
flowchart LR
    subgraph OFFCHAIN["Piano Off-Chain (Inferenza AI, P2P, Telemetria & Routing — 0 Gas per Messaggio)"]
        MC["Mobile Client\n(Magma App Smartphone\nZero GPU locale)"]
        DIR["Discovery & Indexer\n(Legge eventi On-Chain +\nHealth-Check H24 Live)"]
        TN["Host / Trusted Advisor\n(magma-trust-node H24\nRouting, Anti-Downgrade, SLA)"]
        WK["Compute Workers\n(Magma Worker Desktop +\nTether QVAC GPU + HITL)"]
    end

    subgraph ONCHAIN["Piano On-Chain (MagmaComputeEscrow.sol + Tether WDK Gasless ERC-4337)"]
        ESC["MagmaComputeEscrow.sol\n(USDt Escrow, Kaizen Cottimi,\nPro-Rata CU, Worker Vault,\nBreakage 40/30/27/3%)"]
        STK["Delegated USDt Stakers\n(Capitale di Garanzia 2:1\nReal Yield 8% + 30% Breakage)"]
        BNT["Ecosystem Bounty Vault\n(Useful Work Bootstrapping\ncon Auto-Tapering)"]
    end

    MC -->|"1. Sfoglia Reti Verificate"| DIR
    DIR -.->|"Stato Live + Uptime"| TN
    DIR -.->|"Eventi Stake & Piani"| ESC

    MC -->|"2. Compra Pass 10 USDt\nsubscribe(planId) Gasless"| ESC
    MC <-->|"3. Chat AI Streaming cifrato\n(Holepunch P2P / 0 TX)"| TN
    TN <-->|"4. Heartbeat firmato 5s +\nInferenza QVAC + Spot-Check"| WK

    TN -->|"Self-Bond First-Loss >= 15%\nregisterTrustNetwork()"| ESC
    STK -->|"Delega USDt (Unbonding 7gg)\ndelegateStake()"| ESC
    BNT -->|"Job Bootstrapping\ndispatchBountyTask()"| ESC

    TN -->|"Apre/Verifica Cottimo\ndispatchSubscriptionTask()\nverifyAndSettleProRata()"| ESC
    WK -->|"Accetta & Consegna Hash\nclaimTask() / submitResult()"| ESC
    ESC -->|"80% Worker Vault\nRedeem o Auto-Stake"| WK
    ESC -->|"9% Fee + 27% Breakage\nclaimOperatorRewards()"| TN
    ESC -->|"8% Fee + 30% Breakage\nclaimStakerRewards()"| STK
```

> [!NOTE]
> **Domanda chiave del Founder: *"L'Host di rete (Trust Network Operator) è anche un Worker?"***
>
> **Sì, può esserlo! Anzi, nella fase di bootstrap iniziale è lo scenario più comune:** l'Operatore collega 1 o più sue GPU come primi Worker approvati (`setWorkerApproval`) per accendere immediatamente la propria Trust Network e superare la soglia di pubblicazione in Directory (`>= 1` Worker attivo).
>
> Tuttavia, a livello economico e di protocollo **i due ruoli sono completamente disaccoppiati**:
> - **Host / Operatore (`Trusted Advisor H24`):** garantisce infrastruttura sempre accesa, routing, verifica anti-downgrade e deposita il **Self-Bond First-Loss (`>= 15%` dello stake totale)** che risponde per primo in caso di frode (`slashForFraud`). Guadagna **`9%`** sulle CU liquidate + **`27%`** del Breakage mensile + quota Real Yield sul proprio Self-Bond.
> - **Compute Worker (esterno o proprio):** fornisce potenza GPU QVAC con **zero capitale iniziale obbligatorio**; può unirsi a qualsiasi Trust Network (immediatamente se `Open`, previa approvazione `setWorkerApproval` se `Verified`/`Privacy`) e guadagna **`80%`** sulle CU eseguite + **`40%`** del Breakage mensile (con opzione `Auto-Stake` per diventare anche Staker).

### Separazione Responsabilità: Off-Chain vs On-Chain

| Attore | Cosa gira Off-Chain (Tempo Reale, 0 Gas) | Cosa gira On-Chain (`MagmaComputeEscrow.sol`, USDt) |
| :--- | :--- | :--- |
| **Mobile Client (`Magma App`)** | UI Chat, selezione modello, toggle `Fast / Deep Thinking`, ricezione streaming NDJSON/P2P cifrato. | Wallet WDK BIP-39 (Gasless `ERC-4337/EIP-7702`), `subscribe(planId)`, `topUpSubscription()`. |
| **Host / Operatore (`Trust Node H24`)** | Discovery worker, heartbeat 5s, routing model-aware, failover, spot-check anti-downgrade, metering autoritativo CU. | `registerTrustNetwork()`, `createSubscriptionPlan()`, `setWorkerApproval()`, `dispatchSubscriptionTask()`, `verifyAndSettleProRata()`, `settleEpochBreakage()`, `claimOperatorRewards()`. |
| **Compute Worker (`Worker Desktop`)** | Auto-discovery hardware (`nvidia-smi` + AC), pre-flight termico, Policy HITL, esecuzione inferenza locale **Tether QVAC**. | `claimTask()`, `submitResult(taskId, resultHash)`, `redeemWorkerEarnings()`, `restakeWorkerEarnings()`, `setWorkerAutoStake()`. |
| **Delegated Staker** | Consultazione metriche SLA, uptime, storico slashing e APY Real Yield nella Directory. | `delegateStake()`, `claimStakerRewards()`, `requestUnbonding()` (7gg), `withdrawUnbonded()`. |

---

## 2. Journey 1 — Utente Mobile (`Magma App` su Smartphone senza GPU)

### Jobs-To-Be-Done (JTBD — Framework Stanford)
> *"Quando sono fuori casa o lavoro dal mio smartphone senza GPU dedicata, voglio usare modelli AI potenti (`Qwen 3 8B`, `Gemma 4 31B`, Coding Agent) a **10 USDt/mese** con privacy reale e scelta del livello di fiducia, senza dover comprare una GPU da €2.000 e senza mai dover capire o possedere ETH per il gas."*

### Flusso End-to-End (`sequenceDiagram`)

```mermaid
sequenceDiagram
    autonumber
    actor User as Utente Mobile (Magma App)
    participant WDK as Tether WDK (BIP-39 + Gasless 4337)
    participant Dir as Directory Indexer
    participant Escrow as MagmaComputeEscrow.sol
    participant TN as Trust Node H24 (Operatore)
    participant WK1 as Worker GPU A (QVAC)
    participant WK2 as Worker GPU B (Failover)

    User->>WDK: Scarica App e abilita FaceID / Passkey (10s)
    WDK-->>User: Wallet Self-Custodial USDt pronto (0 ETH richiesti)
    User->>Dir: Esplora Trust Networks (Tier, Stake USDt, SLA, Modelli)
    Dir-->>User: Mostra Card (es. Magma Verified Alpha - 100k USDt Stake)

    User->>WDK: Conferma Pass Starter 10 USDt / 10.000 CU
    WDK->>Escrow: subscribe(planId=1) via Paymaster Gasless
    Escrow-->>TN: Evento SubscriptionPurchased (10 USDt in subscriptionPool)
    Escrow-->>User: Pass attivo per 30 giorni (saldo CU visibile)

    User->>TN: Apre Chat (Modello Qwen 3 8B + toggle Fast/Deep Thinking)
    TN->>Escrow: dispatchSubscriptionTask() (riserva micro-blocco da subscriptionPool)
    TN->>WK1: Assegna sessione (verifica Hardware Passport + Anti-Downgrade)
    WK1->>Escrow: claimTask(taskId)
    loop Messaggi in Tempo Reale (0 TX blockchain, 0 gas)
        User->>TN: Invia prompt cifrato
        TN->>WK1: Forward P2P verso QVAC Engine
        WK1-->>User: Streaming NDJSON token in tempo reale (thinking + risposta)
    end

    alt Worker A si scollega o supera soglia termica
        WK1--xTN: Heartbeat perso o T_GPU > 78C
        TN->>WK2: Failover trasparente su Worker B idoneo (stessa ModelClass)
        WK2-->>User: Continua risposta senza cambio modello
    end

    User->>TN: Chiude sessione (es. 1.000 CU usate su 10.000 CU)
    WK1->>Escrow: submitResult(taskId, keccak256_transcript)
    TN->>Escrow: verifyAndSettleProRata(taskId, 1.00 USDt)
    Escrow-->>TN: Liquida 1.00 USDt (80/9/8/3%) e restituisce 9.00 USDt al subscriptionPool
    Escrow-->>User: Ricevuta trasparente: 9.000 CU ancora disponibili fino a fine mese
```

### Tabella Step-by-Step UX & Zero-Friction Design

| # | Step UX (cosa vede/tocca l'utente) | Dietro le Quinte (QVAC / Trust Node / On-Chain) | Attrito Potenziale | Soluzione Magma (Zero-Friction) |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Download & Onboarding (10s):** apre `Magma App`, tocca *"Crea Account Protetto"* e autentica con **FaceID / Passkey**. | **Client + WDK:** genera seed **Tether WDK BIP-39 (`m/44'/60'/0'/0/0`)** nel Secure Enclave del telefono; attiva Account Abstraction **Gasless USDt (`ERC-4337 / EIP-7702`)** con Paymaster. | Paura delle seed phrase da 24 parole e blocco assoluto dovuto all'acquisto di ETH per il gas. | **Zero ETH richiesti:** il gas di onboarding/abbonamento è astratto via WDK Gasless (coperto dalla protocol fee `3%`); backup cifrato Passkey/iCloud opzionale dopo il primo utilizzo. |
| **2** | **Esplorazione Directory Trust Networks:** scorre card chiare con badge Tier (`Open` / `Verified` / `Privacy`), **Stake di garanzia** (es. `100.000 USDt`), Uptime SLA, classi GPU/modelli (`Class S/M/L`) e prezzo Pass. | **Off-Chain Indexer:** combina stato on-chain (`TrustNetworkRegistered`, `totalNetworkStake`, `slashedTasks`) con ping live H24 del Trust Node (`GET /health`, worker online). | L'utente consumer non sa giudicare quale nodo sia affidabile o se un operatore sta barando. | **Trust-at-a-Glance:** mostra solo reti con `>= 1` Worker online e capitale verificato on-chain; etichette leggibili (*"Garantita 100k USDt • 0 Slashing • Modelli 8B–31B"*). |
| **3** | **Selezione Rete & Acquisto Pass `10 USDt`:** seleziona *"Starter Chat & Code — 10 USDt / 30gg"* e conferma con FaceID. | **On-Chain (`MagmaComputeEscrow.sol`):** firma `approve` + `subscribe(planId)` via WDK Gasless. I `10 USDt` vengono custoditi in **`net.subscriptionPool`** (NON inviati subito a un singolo Worker). | Timore di perdere i soldi in anticipo verso un nodo sconosciuto che poi va offline. | **Escrow Protetto + Slashing 2:1:** i fondi restano nel contratto e si sbloccano solo a lavoro verificato; il collaterale della rete copre eventuali frodi/disservizi. |
| **4** | **Chat in Tempo Reale:** sceglie modello (`Qwen 3 8B`, `Gemma 4 31B`, Coding Agent) e toggle `⚡ Fast / 🧠 Deep Thinking`; riceve token in streaming immediato. | **Off-Chain (QVAC + Trust Node):** **0 TX blockchain e 0 gas per messaggio**. Il Trust Node apre un cottimo di sessione (`dispatchSubscriptionTask`), instrada P2P/cifrato verso un Worker con VRAM idonea (`+15%` margin) e blocca ogni downgrade (`HTTP 503` se manca GPU adeguata). | Latenza crypto per messaggio o truffa nascosta (*model downgrade* da 31B a 600M). | **Zero-TX Messaging + Garanzia Anti-Model-Downgrade:** `specHash` vincola il modello richiesto; spot-check deterministici (`RM-04`) + First-Loss Slashing rendono economicamente suicida il downgrade. |
| **5** | **Cambio / Failover Trasparente:** continua la conversazione senza accorgersi se la GPU remota si surriscalda o si scollega. | **Off-Chain + Kaizen Recovery:** il Trust Node riceve heartbeat ogni 5s (`ac_power && temp_c <= 78°C`). Se Worker A cade, ruota la richiesta su Worker B della stessa rete; il cottimo scaduto viene ripreso via `reclaimExpiredTask()` con **0 payout** a Worker A (`abandonedTasks++`). | Chat bloccata a metà risposta perché un PC domestico è stato spento dal proprietario. | **Failover Automatico & Kaizen Atomicity:** l'utente non paga per lavoro incompleto e la sessione riprende su un altro Worker della rete. |
| **6** | **Chiusura Sessione & Metering Pro-Rata:** vede il riepilogo pulito (*"Sessione completata: 1.000 CU usate — 9.000 CU residue fino al giorno 30"*), con opzione top-up solo se serve. | **On-Chain Pro-Rata:** Worker firma `submitResult(taskId, resultHash)`; l'Operatore liquida **solo le CU usate** con `verifyAndSettleProRata(taskId, actualRewardUsed)` (`1.00 USDt` su 10). I `9.00 USDt` inutilizzati tornano istantaneamente in `subscriptionPool`. | Paura di consumare l'intero abbonamento in una sola breve chat. | **Settlement Pro-Rata Reale:** paghi dal tuo Pass solo ciò che consumi; se finisci le CU prima del mese puoi aggiungere blocchi extra via `topUpSubscription()` senza cambiare rete. |

> [!TIP]
> **Stato di Implementazione Journey 1:** il flusso `subscribe` -> `dispatchSubscriptionTask` -> streaming NDJSON QVAC (`Fast / Deep Thinking`) -> `verifyAndSettleProRata` è **già funzionante live** su Sepolia/Web Console (`v0.2.0-beta`). L'app mobile nativa, il Paymaster Gasless `ERC-4337/EIP-7702` e il failover multi-worker P2P sono pianificati tra **`RM-04`**, **`RM-05`** e **`LATER`**.

---

## 3. Journey 2 — Host di Rete / Trusted Advisor (Lancio di una Trust Network visibile in App)

### Jobs-To-Be-Done (JTBD — Framework Stanford)
> *"Ho un server Linux/cloud acceso H24 (ed eventualmente 1 o più GPU mie) e capitale in USDt: voglio lanciare la mia Trust Network AI certificata, attirare capitale da USDt Staker e capacità da Worker esterni, e generare ricavi ricorrenti (**`9%` commissione attiva** + **`27%` Breakage mensile** + yield sul mio Self-Bond)."*

### Flusso End-to-End (`flowchart TD`)

```mermaid
flowchart TD
    S1["Step 1: Setup Trust Node H24\nInstalla magma-trust-node su VPS/Server\nCollega wallet WDK Operatore + sceglie Tier\n(Open / Verified / Privacy)"]
    S2["Step 2: Configurazione Tokenomics e Piani\nDefinisce Fee Split (es. 80/9/8/3%) e crea\nSubscriptionPlan on-chain via createSubscriptionPlan()\n(es. Starter 10 USDt / Heavy Forge 250 USDt)"]
    S3["Step 3: Deposito Self-Bond First-Loss >= 15%\nChiama registerTrustNetwork() su MagmaComputeEscrow\nBlocca es. 20.000 USDt on-chain\n(Slashing prioritario in caso di frode)"]
    S4["Step 4: Apertura Staking Delegato USDt\nStaker esterni chiamano delegateStake()\nes. +80.000 USDt -> 100.000 USDt Stake Totale\nCapacita cottimi simultanei 2:1 = 50.000 USDt"]
    S5["Step 5 (Opzionale): Bootstrap GPU Proprie\nCollega 1+ GPU proprie come primi Worker\nApprova indirizzi via setWorkerApproval(id, addr, true)\nAttiva Ecosystem Bounty Vault se idoneo"]
    S6["Step 6: Discovery Automatica in Magma App\nIndexer legge TrustNetworkRegistered + StakeDelegated\n+ verifica Health-Check live (>= 1 Worker online)\nCard pubblicata su Magma App e Worker Desktop"]
    REV["Flusso Ricavi Operatore H24\n9% Fee Attiva su CU liquidate +\n27% Breakage mensile (settleEpochBreakage) +\nQuota Real Yield sul proprio Self-Bond"]

    S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> REV
```

### Tabella Step-by-Step Operatore & Discovery

| # | Step UX (cosa fa l'Operatore) | Dietro le Quinte (Trust Node / On-Chain) | Attrito Potenziale | Soluzione Magma (Zero-Friction) |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Setup Trust Node H24:** lancia `magma-trust-node` (Docker/binario firmato) su un server H24, collega il proprio wallet **Tether WDK** e seleziona il Tier (`Open`, `Verified`, `Privacy`). | **Off-Chain + WDK:** nodo Rust leggero (`magma-trust-node`) senza GPU obbligatoria sul server di controllo; chiavi Operatore segregate (`OPERATOR_PK` in keystore/WDK). | Complessità sistemistica di configurare certificati, RPC e parametri di rete manualmente. | **Wizard CLI / Dashboard Operatore:** preset pronti per Tier (`Open 85/6/6/3%`, `Verified 80/9/8/3%`, `Privacy 75/12/10/3%`) validati automaticamente prima del deploy. |
| **2** | **Configurazione Piani di Abbonamento:** sceglie la specializzazione della rete (es. *"Consumer Chat & Code"* `10 USDt / 10k CU` oppure *"Heavy Forge LoRA"* `250 USDt / 400k CU`, zero chat). | **On-Chain:** chiama `createSubscriptionPlan()` impostando `priceUsdt`, `billingPeriodSecs`, `includedComputeUnits`, `topUpPricePer1kCu`, `allowedWorkloadMask` (bitmask `Chat/Code/Batch/LoRA/Multimodal`) e `minJobComputeUnits`. | Difficoltà nel prevenire abusi o richieste incompatibili con le GPU della propria rete. | **Specializzazione Nativa On-Chain:** la bitmask `allowedWorkloadMask` e `minJobComputeUnits` filtrano a monte il traffico indesiderato (es. zero chat su una farm LoRA). |
| **3** | **Deposito Self-Bond First-Loss (`>= 15%`):** deposita il proprio collaterale iniziale (es. `20.000 USDt`) per registrare la rete. | **On-Chain:** chiama `registerTrustNetwork()` (`_safeTransferFrom` su USDt -> emette `TrustNetworkRegistered`). Il Self-Bond è esposto **per primo** a `slashForFraud()` (e può essere incrementato con `addSelfBond()`). | Scetticismo di clienti e staker verso nuovi operatori senza reputazione pregressa. | **Skin-in-the-Game Verificabile:** il contratto impone matematicamente `MIN_SELF_BOND_RATIO_BPS = 1.500` (`>= 15%`); l'Operatore perde il proprio capitale prima di toccare un solo centesimo degli Staker. |
| **4** | **Apertura allo Staking Delegato:** condivide il profilo della rete per attrarre **USDt Stakers** fino al tetto consentito dal proprio Self-Bond. | **On-Chain:** gli Staker chiamano `delegateStake(networkId, amount)` (emette `StakeDelegated`). Con `20.000 USDt` di Self-Bond + `80.000 USDt` delegati = **`100.000 USDt`** di garanzia totale -> **`50.000 USDt`** di capacità cottimi simultanei (`MAX_ACTIVE_CAPACITY_BPS = 50%`, ratio `2:1`). Unbonding fisso `7 days`. | Calcolo complesso dei rendimenti staker e rischio fuga di capitale durante una frode. | **Contabilità O(1) Share-Based & Unbonding 7gg:** `accRewardPerShare` distribuisce Real Yield (`8%` attivo + `30%` Breakage) senza cicli onerosi; le quote in unbonding restano esposte a slashing per 7 giorni. |
| **5** | **(Opzionale) Bootstrap con GPU Proprie:** collega le proprie workstation/server GPU come primi Worker della rete per iniziare subito a servire traffico. | **Off-Chain + On-Chain:** avvia `magma-worker` sulle proprie GPU e firma `setWorkerApproval(networkId, workerAddr, true)` (emette `WorkerApprovalUpdated`). Se raggiunge `minNetworkStake`, può anche ricevere job reali dall'**Ecosystem Bounty Vault** (`dispatchBountyTask`). | Problema *cold-start*: nessun cliente si abbona a una rete con `0` GPU online e nessun Worker entra se non ci sono job. | **Dual Bootstrap:** proprie GPU per SLA giorno-1 + **Ecosystem Bounty Vault** con auto-tapering che paga lavoro utile reale finché non decolla il volume commerciale. |
| **6** | **Discovery & Visibilità Automatica in App:** senza inviare moduli manuali né approvazioni centralizzate, la rete appare nella **Directory** di `Magma App` e `Magma Worker Desktop`. | **Indexer + Live Health-Check:** l'indexer legge gli eventi on-chain (`TrustNetworkRegistered`, `SubscriptionPlanCreated`, `StakeDelegated`) e interroga lo stato live del Trust Node (`>= 1` Worker attivo con heartbeat `< 180s`, uptime verificato). | Rischio che reti "fantasma" (registrate on-chain ma spente) rovinino l'esperienza in app. | **Listing Condizionato alla Liveness:** visibilità automatica **solo** se combinazione valida di collaterale on-chain + almeno 1 Worker realmente online e verificato; se i Worker scendono a 0, la card passa in stato *"Offline / Pausa"*. |

> [!NOTE]
> **Riepilogo Economia Operatore (Tier Verified `80/9/8/3%`):** su ogni cottimo pro-rata liquidato, l'Operatore accumula **`9%`** in `net.operatorRewards` + la propria quota pro-rata dell'`8%` Staker Yield proporzionale al Self-Bond. A fine mese (rispettando `minBreakageInterval`), invoca `settleEpochBreakage()` sulla quota non consumata del `subscriptionPool`, incassando il **`27%` Operator H24 Stability Reserve** (più quota Self-Bond del `30%` Staker Boost), prelevabile in un click tramite `claimOperatorRewards()`.

---

## 4. Journey 3 — Utente Compute Worker (Unirsi a una Trust Network & Monetizzare la propria GPU)

### Jobs-To-Be-Done (JTBD — Framework Stanford)
> *"Ho un PC gaming o una workstation (es. RTX 3070 / 4090) inattiva 18 ore al giorno: voglio farla guadagnare **USDt reali** in totale sicurezza termica, senza configurazioni CLI complicate, senza falsi positivi antivirus e senza che il PC rallenti mai mentre lavoro o gioco."*

### Flusso End-to-End (`sequenceDiagram`)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Proprietario GPU (Worker Desktop)
    participant App as Magma Worker Desktop + QVAC
    participant GPU as Hardware Locale (nvidia-smi + AC)
    participant Dir as Directory Worker
    participant TN as Trust Node H24 (Operatore)
    participant Escrow as MagmaComputeEscrow.sol

    Owner->>App: Installa binario firmato (Code Signing + WDK)
    App->>GPU: Auto-Discovery Passaporto Hardware (5s)
    GPU-->>App: RTX 3070 8 GiB, T=52C, AC=OK -> Class M (4x CU)
    App-->>Owner: Mostra modelli ammessi (esclude automaticamente Class L/XL)

    Owner->>Dir: Sfoglia Trust Networks (Payout 80%, Volume CU, Stake)
    Owner->>TN: Clic su Join Trust Network (es. Magma Verified Alpha)
    alt Rete Tier Open
        TN-->>App: Accesso immediato (0 attesa)
    else Rete Tier Verified o Privacy
        TN->>App: Mini-benchmark / Spot-Check Anti-Downgrade (15s)
        App-->>TN: Prova hardware & output QVAC valido
        TN->>Escrow: setWorkerApproval(networkId, workerAddr, true)
    end

    Owner->>App: Imposta Policy HITL (Max 74C, Solo AC, Auto-Accept <= 30 min)
    loop Operativita Continua (Heartbeat 5s + Cottimi)
        App->>TN: Heartbeat firmato (VRAM libera, Temp, AC)
        TN->>App: Offerta Cottimo (modello Class M, durata 15 min)
        App->>App: Pre-Flight + HITL (<= 30 min Auto-Accept, > 30 min Popup utente)
        App->>Escrow: claimTask(taskId)
        App->>GPU: Inferenza locale via Tether QVAC
        App->>Escrow: submitResult(taskId, resultHash)
        TN->>Escrow: verifyAndSettleProRata(taskId, usedUsdt)
        Escrow-->>App: Accredita 80% nel Worker Vault (0 gas per ricevere)
    end

    Note over Escrow,App: Fine mese: settleEpochBreakage() accredita +40% Loyalty Bonus pro-rata CU
    alt Scelta A: Liquidita Immediata (Redeem)
        Owner->>Escrow: Clic su Preleva USDt -> redeemWorkerEarnings(networkId)
        Escrow-->>Owner: Trasferisce saldo Vault sul wallet WDK (1 sola TX)
    else Scelta B: Auto-Stake Flywheel (Compounding)
        Owner->>Escrow: Attiva toggle Auto-Stake -> setWorkerAutoStake(networkId, true)
        Escrow-->>Owner: Guadagni futuri convertiti in Delegated Stake (+8% Fee + 30% Breakage)
    end
```

### Tabella Step-by-Step UX & Tutela Hardware

| # | Step UX (cosa vede/tocca l'utente) | Dietro le Quinte (QVAC / HITL / On-Chain) | Attrito Potenziale | Soluzione Magma (Zero-Friction) |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Installazione `Magma Worker Desktop` (`< 3 min`):** esegue installer nativo Windows/Linux, genera o importa wallet **Tether WDK** non-custodial. | **Packaging (`RM-05`) + QVAC:** singolo pacchetto con binario Rust firmato (**Authenticode EV/OV Code Signing**), motore **Tether QVAC** integrato e derivazione BIP-39 locale. | Windows Defender / Norton quarantena binari Rust non firmati (`IDP.Generic`), spaventando l'utente. | **Code Signing & Checksum Firmati (`RM-05`):** firma digitale riconosciuta da OS/AV + installazione guidata senza toccare terminale né Docker. |
| **2** | **Auto-Discovery Passaporto Hardware (5s):** vede subito la propria scheda riconosciuta (es. `RTX 3070 • 8 GiB • Class M • 4x CU`) con la lista verde dei modelli compatibili. | **Off-Chain (`magma-telemetry` + `magma-core`):** interroga `nvidia-smi` + stato AC (`Win32_Battery`); applica margine sicurezza VRAM `+15%` (`vram_free >= model_vram * 1.15`) e genera `CapabilityProfile`. | L'utente non conosce quantizzazioni Q4/Q8 né quanta VRAM serve per ogni LLM. | **Zero Configurazione Modelli:** i modelli troppo pesanti (es. `Class L 31B` su 8 GiB) sono esclusi automaticamente; se l'utente apre un gioco, il profilo si declassa al battito successivo (5s). |
| **3** | **Scelta & Adesione Trust Network:** apre la **Directory Worker**, ordina per payout (`80–85%`), domanda CU e Stake dell'Operatore, poi clicca **`Join Trust Network`**. | **Off-Chain + On-Chain:** per Tier `Open` inizia subito a ricevere offerte; per Tier `Verified`/`Privacy` esegue un rapido test anti-downgrade e l'Operatore firma `setWorkerApproval(networkId, worker, true)` on-chain. | Timore di lavorare gratis per un Operatore disonesto o insolvente. | **Trasparenza Escrow On-Chain:** il Worker accetta solo task già finanziati on-chain (`TaskStatus.Open`) su reti sovra-collateralizzate `2:1`; lo smart contract garantisce matematicamente lo split `80%`. |
| **4** | **Configurazione Policy HITL:** regola 3 slider intuitivi: **Temperatura Max** (es. `74°C` avvio / `82°C` stop), **Solo Corrente AC**, **Auto-Accept** (es. `<= 30 min`, popup conferma umana per job più lunghi). | **Off-Chain (`HitlPolicy` + `evaluate_offer`):** ogni offerta passa prima il Pre-Flight termico/VRAM/AC, poi la regola HITL (`auto_accept_max_minutes`, `min_reward_usdt_per_hour`). | Paura di rovinare la GPU, scaricare la batteria del laptop o subire lag improvvisi mentre si usa il PC. | **Human-in-the-Loop & Thermal Guard:** pausa istantanea con 1 click (o auto-pausa se `T_GPU` sale / stacchi la corrente); nessun job pesante parte senza consenso esplicito. |
| **5** | **Esecuzione Cottimi & Accumulo nel Worker Vault:** guarda il contatore USDt crescere in tempo reale mentre il PC è in idle (più bonus mensile visibile a fine epoca). | **On-Chain + Off-Chain:** `claimTask()` -> inferenza QVAC -> `submitResult(taskId, resultHash)` -> `verifyAndSettleProRata()`. Lo smart contract accredita l'**`80%`** in **`workerVaultBalance[networkId][worker]`** (e a fine mese il **`40%`** del Breakage via `settleEpochBreakage`). | Micro-payout mangiati dalle commissioni di rete o troppe transazioni da gestire fiscalmente. | **Worker Vault Zero-Gas Accrual:** ricevere pagamenti di 50 cottimi non costa gas al Worker; i guadagni si accumulano in modo atomico e trasparente nel Vault on-chain. |
| **6** | **Scelta di Liquidità (`Redeem` vs `Auto-Stake Flywheel`):** sceglie con un toggle se incassare subito in USDt o reinvestire automaticamente nello Staking della rete. | **On-Chain (`MagmaComputeEscrow.sol`):** `redeemWorkerEarnings(networkId)` trasferisce tutto sul wallet WDK in 1 TX; `restakeWorkerEarnings()` converte una quota manuale; `setWorkerAutoStake(networkId, true)` attiva il compounding automatico in Delegated Stake (con fallback sicuro al Vault se si raggiunge il cap `15%` Self-Bond). | Il Worker vuole sia flessibilità di incasso sia crescita dei rendimenti senza procedure DeFi complesse. | **One-Click Liquidity & Flywheel:** da semplice fornitore GPU a **Staker co-proprietario del Real Yield** (`+8%` fee attive + `+30%` Breakage) con un solo interruttore in UI. |

---

## 5. Mappa Attriti Critici & Implicazioni per `RM-04` / `RM-05` (Stanford Discovery Output)

L'analisi dei 3 User Journey fa emergere **4 rischi UX/prodotto prioritari** che determinano direttamente il backlog di `RM-04` (Multi-Worker P2P & Anti-Sybil) e `RM-05` (Packaging Produzione & Pilot Onboarding):

| # | Attrito / Rischio Critico Emerso | Impatto sui Journey | Soluzione Architetturale Magma | Milestone Collegata |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Barriera Gas / ETH in Onboarding (Crypto UX Cliff):** utenti mobile e possessori di GPU gaming abbandonano immediatamente se devono comprare ETH su un exchange per pagare gas. | Blocca l'acquisizione su **Journey 1** (acquisto Pass `10 USDt`) e **Journey 3** (`claimTask` / `submitResult` / `redeem`). | **Tether WDK Gasless (`ERC-4337 / EIP-7702` Paymaster)** sponsorizzato/dedotto in USDt dalla protocol fee `3%` + accumulo multi-task nel **Worker Vault** (1 sola TX di `redeemWorkerEarnings` quando desiderato). | **`RM-04` / `RM-05`** (estensione di `RM-03` WDK) |
| **2** | **NAT / Firewall Domestici & Spoofing Hardware dei Worker:** il 95% delle GPU consumer sta dietro router domestici/CGNAT senza IP pubblico; inoltre un worker malevolo potrebbe falsificare `nvidia-smi` o fare *model downgrade*. | Impedisce connessioni WAN reali tra Trust Node e Worker (**Journey 1, 2, 3**) ed espone il Self-Bond dell'Operatore a slashing. | Trasporto **Holepunch P2P / Blind Relay (reverse tunnel outbound-only)** così il Worker non apre mai porte sul router + **heartbeat firmati crittograficamente** (chiave WDK) + **spot-check deterministici su seed/logprobs** anti-downgrade. | **`RM-04` (NOW — Priorità #1)** |
| **3** | **Falsi Positivi Antivirus Windows (Norton `IDP.Generic`):** eseguibili Rust non firmati che aprono socket e invocano subprocess vengono bloccati in quarantena su Windows consumer. | Distrugge la fiducia in fase di installazione su **Journey 3** (tasso di abbandono `> 80%` al primo avviso rosso). | Pipeline di release CI/CD con certificato **Authenticode EV/OV Code Signing** per `magma-worker.exe` e `magma-trust-node.exe`, checksum firmati e installer guidato con auto-updater (`< 3 min` setup). | **`RM-05` (NEXT — Pilot Readiness)** |
| **4** | **Cold-Start di Nuove Trust Network (Chicken-and-Egg):** un nuovo Operatore senza utenti paganti fatica ad attrarre Worker; senza Worker online non appare nella Directory per gli utenti mobile. | Rallenta la nascita di nuovi **Host (Journey 2)** e la liquidità computazionale iniziale. | Triplo meccanismo già nel protocollo: **(a)** l'Operatore collega le proprie GPU come primi Worker di bootstrap; **(b)** **Ecosystem Bounty Vault con Auto-Tapering** (`dispatchBountyTask` paga lavoro utile reale e si spegne appena `commercialVolumeDay >= autoTaperVolumeLimit`); **(c)** **Worker Auto-Stake Flywheel** che fa crescere il collaterale organicamente. | **Attivo in Contract (`v0.2.0-beta`) + Attivazione Pilot (`RM-05` / `LATER`)** |

---

## 6. Blueprint Pronto per Pitch Deck (3 Slide Compatte IT / EN)

Contenuti pronti per essere importati direttamente nel Google Slides Deck di Magma (`magma.crypto`), ottimizzati per leggibilità executive (titolo + 4 bullet incisivi ciascuna).

### Slide A — Mobile User Journey (`Magma App`)

**Titolo IT:** `AI Potente su Smartphone a 10 USDt/Mese — Zero GPU, Zero ETH, Privacy Reale`
- **Onboarding in 10 secondi:** Wallet self-custodial **Tether WDK (BIP-39)** protetto da FaceID/Passkey in modalità **Gasless USDt** (`ERC-4337/EIP-7702`) — zero ETH e zero gas da gestire.
- **Scelta Trasparente della Rete:** Directory live di **Trust Networks** filtrate per Tier (`Open / Verified / Privacy`), collaterale on-chain (es. `100.000 USDt` in escrow `2:1`) e modelli certificati (`Qwen 3 8B`, `Gemma 4 31B`).
- **Chat Streaming a 0 TX On-Chain:** Il Pass da `10 USDt` resta protetto nel `subscriptionPool`; ogni messaggio viaggia off-chain via P2P cifrato con toggle `Fast / Deep Thinking` e garanzia **Anti-Model-Downgrade**.
- **Paghi Solo le CU Usate (Pro-Rata):** A fine sessione lo smart contract liquida solo le Compute Units consumate (`verifyAndSettleProRata`) e lascia il residuo disponibile per tutto il mese, con failover trasparente tra GPU.

**Title EN:** `Powerful Mobile AI at 10 USDt/Month — Zero GPU, Zero ETH, Real Privacy`
- **10-Second Onboarding:** Self-custodial **Tether WDK (BIP-39)** wallet secured by FaceID/Passkey with **Gasless USDt** (`ERC-4337/EIP-7702`) — zero ETH required.
- **Verified Network Discovery:** Live Directory of **Trust Networks** ranked by Tier (`Open / Verified / Privacy`), on-chain collateral (e.g., `100k USDt` at `2:1` coverage), SLA uptime, and certified models (`Qwen 3 8B`, `Gemma 4 31B`).
- **Zero-TX Real-Time Streaming:** The `10 USDt` Pass stays escrowed in `subscriptionPool`; every prompt streams off-chain over encrypted P2P with `Fast / Deep Thinking` toggle and enforced **Anti-Model-Downgrade**.
- **True Pro-Rata Metering:** Only executed Compute Units settle on-chain (`verifyAndSettleProRata`), keeping unused quota available all month with seamless multi-worker failover.

---

### Slide B — Host / Operator Launch & Trust Discovery

**Titolo IT:** `Lancia la Tua Trust Network AI H24 — Self-Bond, Staking Delegato e Discovery Automatica`
- **Ruoli Disaccoppiati (ma Componibili):** L'Operatore gestisce routing H24, verifica e garanzie (e può collegare proprie GPU per il bootstrap iniziale), mentre Worker esterni scalano la capacità senza mettere capitale.
- **Skin-in-the-Game On-Chain:** Deposito di **Self-Bond First-Loss (`>= 15%`)** tramite `registerTrustNetwork()` e piani personalizzati (`10 USDt` Chat/Code vs `250 USDt` Heavy LoRA) tramite `createSubscriptionPlan()`.
- **Leva di Capitale con Staking Delegato:** Gli USDt Stakers delegano collaterale (`delegateStake`, unbonding 7gg) fino a sbloccare capacità cottimi `2:1` (es. `20k` Self-Bond + `80k` Delegated = `50k USDt` escrow simultaneo).
- **Pubblicazione Automatica & Ricavi Ricorrenti:** Eventi on-chain + health-check live (`>= 1` Worker online) pubblicano automaticamente la rete in App, generando **`9%` fee attiva + `27%` Breakage mensile** (+ yield sul Self-Bond).

**Title EN:** `Launch Your Own 24/7 AI Trust Network — Self-Bond, Delegated Staking & Auto-Discovery`
- **Decoupled yet Composable Roles:** Operators run 24/7 routing, verification, and SLA guarantees (optionally bootstrapping with their own GPUs), while external Workers scale compute with zero upfront capital.
- **Verifiable Skin-in-the-Game:** Operators lock a **First-Loss Self-Bond (`>= 15%`)** via `registerTrustNetwork()` and define specialized on-chain plans (`10 USDt` Chat/Code vs `250 USDt` Heavy LoRA).
- **2:1 Collateralized Capital Scaling:** External USDt Stakers delegate liquidity (`delegateStake`, 7-day unbonding) to unlock `50%` active escrow capacity (e.g., `20k` Self-Bond + `80k` Delegated = `50k USDt` concurrent capacity).
- **Permissionless Discovery & Recurring Yield:** On-chain events plus live health checks (`>= 1` active Worker) auto-list the network in Magma App, earning **`9%` active fees + `27%` monthly Breakage** (+ Self-Bond Real Yield).

---

### Slide C — Compute Worker Join & Auto-Stake Flywheel

**Titolo IT:** `Monetizza la Tua GPU in Sicurezza Termica — Da Worker a Staker con un Click`
- **Setup Zero-Attrito (`< 3 min`):** Binario firmato (`Code Signing`) con **Tether QVAC** + wallet **WDK** integrati; **Auto-Discovery Hardware (5s)** classifica la GPU (`Class S/M/L/XL`) ed esclude automaticamente modelli incompatibili.
- **Controllo Totale HITL & Sicurezza Termica:** Policy personalizzabili (`T_GPU <= 74°C`, solo corrente AC, auto-accept `<= 30 min`, popup per job pesanti) e pausa istantanea per lavorare o giocare senza lag.
- **Worker Vault Zero-Gas & Loyalty Bonus:** Ogni cottimo verificato accredita **`80%`** nel **Worker Vault** senza costi gas per micro-task, più il **`40%` del Breakage mensile** ripartito pro-rata sulle CU lavorate.
- **Redeem o Auto-Stake Flywheel:** Un click per prelevare USDt sul wallet WDK (`redeemWorkerEarnings`), oppure toggle **`Auto-Stake`** (`setWorkerAutoStake`) per reinvestire i guadagni e incassare **`+8%` fee + `+30%` Breakage Real Yield**.

**Title EN:** `Monetize Your Idle GPU Safely — From Compute Worker to Yield Staker in One Click`
- **Zero-Friction Setup (`< 3 min`):** Code-signed desktop binary bundling **Tether QVAC** + **WDK** wallet; 5-second **Hardware Passport Auto-Discovery** assigns `Class S/M/L/XL` and blocks oversized models automatically.
- **HITL & Thermal Protection:** User-defined safety guardrails (`T_GPU <= 74°C`, AC power only, auto-accept `<= 30 min`, human popup for heavy jobs) with instant pause so gaming/work is never disrupted.
- **Zero-Gas Worker Vault & Monthly Bonus:** Verified tasks credit **`80%`** directly into the on-chain **Worker Vault** with zero per-task receive gas, plus a **`40%` monthly Breakage Loyalty Bonus** pro-rata to CU worked.
- **Instant Redeem or Auto-Stake Flywheel:** Withdraw USDt to WDK anytime in one tx (`redeemWorkerEarnings`), or flip **`Auto-Stake`** (`setWorkerAutoStake`) to compound earnings into Delegated Stake (**`+8%` active fees + `+30%` Breakage Real Yield**).
