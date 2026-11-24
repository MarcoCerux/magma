# RFC-001: Magma Protocol (`magma.crypto`)

- **Nome Progetto:** **Magma** — *Compute & Trust Layer for Tether QVAC*
- **Identità Web3:** `magma.crypto`
- **Stato:** Draft v0.2
- **Stack Target:**
  - **Core, Worker Node, Telemetry & Trust Network Server:** **Rust** (`tokio`, `serde`, `thiserror`, `alloy` per EVM compatibile BIP-39 con Tether WDK, `clap` per CLI/HITL)
  - **Smart Contract Settlement & Staking:** **Solidity `^0.8.24`** (testabile con **Foundry**, anch'esso in Rust)
  - **AI Execution Engine:** **Tether QVAC** (`qvac-fabric-llm.cpp` / `@qvac/sdk` local server & P2P transport)
  - **Valuta di Settlement:** **USDt / EURt** (ERC-20, 6 decimali) compatibile con **Tether WDK**

---

## 1. Obiettivo e Visione

**Magma** è un layer modulare sopra **Tether QVAC** e **Tether WDK** che abilita un mercato decentralizzato di calcolo AI (inferenza batch e fine-tuning LoRA/BitNet) fondato su cinque pilastri:

1. **Lavoro a cottimo atomico (metodologia Kaizen):** nessuna remunerazione per lavoro non assegnato, incompleto o scaduto.
2. **Macro-unità sostenibili:** job computazionali consistenti (es. 20–60 min), sostenibili con settlement diretto in USDt senza overhead da micro-transazioni.
3. **Human-in-the-Loop (HITL) + Pre-flight Hardware/Termico:** il demone Rust `magma-worker` verifica prima capacità GPU, VRAM, temperatura e alimentazione, poi applica le regole dell'utente (es. auto-accetta ≤ 30 min) o chiede conferma esplicita.
4. **Trust Networks a livelli con Delegated Staking in USDt:** mercati selezionabili per privacy e SLA (`Open`, `Verified`, `Privacy`), con *Real Yield* generato esclusivamente da ricavi reali di calcolo e *First-Loss Slashing* sull'Operatore.
5. **Ecosystem Bounty Vault (Useful Work Bootstrapping):** sponsor (es. Tether o fondazioni open-source) avviano la rete finanziando *cottimi utili reali* (es. dataset QVAC Genesis, fine-tuning open) con *auto-tapering* automatico man mano che cresce la domanda organica.

---

## 2. Architettura di Alto Livello

```mermaid
flowchart TB
    subgraph Demand["Domanda (Clienti & Ecosystem Bounties)"]
        User["Utente / Applicazione\n(es. 10,00 USDt)"]
        Bounty["Ecosystem Bounty Vault\n(Sponsor / Useful Work)"]
    end

    subgraph Chain["Settlement & Trust Layer (EVM L2 + WDK / Alloy)"]
        Escrow["MagmaComputeEscrow.sol\n- Cottimo State Machine\n- Trust Network Staking\n- First-Loss Slashing\n- Fee Split 80/9/8/3%"]
    end

    subgraph Network["Trust Network (magma-trust-node in Rust)"]
        TN["Trusted Advisor H24\n- Self-Bond (First-Loss)\n- Peer Vetting & Privacy Tier\n- Task Scheduling & Verification"]
        Stakers["USDt Stakers\n(Delegated Collateral)"]
    end

    subgraph Edge["Compute Worker (magma-worker in Rust)"]
        Gov["magma-telemetry\n(nvidia-smi, VRAM, Temp, AC)"]
        HITL["HITL & Auto-Policy\n(es. Auto-Accept <= 30 min)"]
        QVAC["magma-qvac Adapter\n(QVAC Fabric / Local Server)"]
        WDK["magma-ledger (BIP-39 / WDK)\n(Self-Custodial Payout)"]
    end

    User -->|"Deposita Escrow (10 USDt)"| Escrow
    Bounty -->|"Inietta Useful Work Bounties\n(con Auto-Tapering)"| Escrow
    Stakers -->|"Delegano USDt"| Escrow
    TN <-->|"Claim / Verify / Settle"| Escrow
    TN <-->|"Task Offer & Result"| Gov
    Gov --> HITL
    HITL --> QVAC
    Escrow -->|"80% Payout Diretto"| WDK
```

---

## 3. Perché Rust per i Nodi Magma

- **Impronta minima in background:** `magma-worker` gira mentre la GPU del PC lavora a pieno carico — zero garbage collector, pochi MB di RAM, singolo binario nativo per Windows/Linux/macOS.
- **Sicurezza dei tipi per la macchina a stati:** gli `enum` di Rust modellano in modo esaustivo gli stati del cottimo (`Open`, `Claimed`, `Submitted`, `Settled`, `Slashed`) eliminando stati invalidi a compile-time.
- **Concorrenza affidabile:** `tokio` gestisce in parallelo il monitoraggio termico periodico, la comunicazione P2P/HTTP col Trust Network e la firma delle transazioni EVM (`alloy`).
- **Interoperabilità con Tether QVAC e WDK:**
  - Con **QVAC:** comunicazione via adapter trait `ComputeBackend` (inizialmente tramite QVAC Local Server / CLI subprocess; estendibile via FFI C verso `qvac-fabric-llm.cpp`).
  - Con **Tether WDK:** i wallet usano derivazione standard **BIP-39 / BIP-44 (`m/44'/60'/0'/0/0`)**, quindi lo stesso seed funziona in modo trasparente sia nei nodi Rust (`alloy`) sia nelle app/wallet costruiti con `@tetherto/wdk-wallet-evm`.

---

## 4. Macchina a Stati del Cottimo (Kaizen Atomicity)

```mermaid
stateDiagram-v2
    [*] --> Open: createTask() / dispatchBountyTask()\n[Escrow bloccato]
    Open --> Claimed: claimTask(taskId)\n[Solo Worker autorizzato + Deadline fissata]
    Claimed --> Open: reclaimExpiredTask()\n[Deadline scaduta -> 0 payout, penalità reputazione]
    Claimed --> Submitted: submitResult(taskId, resultHash)\n[Solo Worker assegnato & entro Deadline]
    Submitted --> Settled: verifyAndSettle(taskId)\n[Verifica superata -> Split 80/9/8/3%]
    Submitted --> Slashed: slashForFraud()\n[Risultato falso/SLA violato -> First-Loss Slashing]
    Open --> Cancelled: cancelOpenTask()\n[Rimborso 100% al Requester / Bounty Vault]
```

---

## 5. Worker Node: Pre-Flight Hardware/Termico + HITL

### Fase A — Auto-Discovery del Passaporto Hardware & Thermal Pre-Flight (`magma-telemetry` + `magma-core/models`)
All'avvio e ad ogni *heartbeat* periodico (es. ogni 60s), il demone Rust interroga l'hardware locale senza configurazione manuale (`nvidia-smi` / QVAC `getSystemResources` / stato AC) e genera un **`CapabilityProfile`** inviato come feedback al Trust Network:
- **Auto-classificazione in Classi di Modello (`ModelClass`):**
  - `Class S (Edge/Fast — 1x CU)`: 2–4 GB VRAM (`QWEN3_600M`, `LLAMA_3_2_1B`)
  - `Class M (Laptop GPU — 4x CU)`: 8–12 GB VRAM (`GEMMA4_4B`, `QWEN3_8B_INST_Q4_K_M`)
  - `Class L (Workstation — 12x CU)`: 24–48 GB VRAM (`QWEN3_6_35B_A3B`, `GEMMA4_31B`, `FLUX`)
  - `Class XL (Cluster/Sharded — 30x CU)`: 128+ GB (`DEEPSEEK_V4_304B_SHARD`, `GPT_OSS_120B`)
- **Adattamento dinamico live:** se un'altra app/gioco occupa VRAM o alza la temperatura, il nodo declassa automaticamente il proprio annuncio alla rete al battito successivo (evitando cottimi falliti).
- **Anti-Model-Downgrade:** il modello richiesto è vincolato nell'hash del cottimo; spot-check deterministici su seed/logprobs + *First-Loss Slashing* impediscono a un worker di sostituire un modello Class M/L con un modello Class S.
- **Soglie Pre-Flight:** VRAM libera $\ge \text{VRAM}_{\text{modello}} \times 1.15$, Temperatura GPU $\le T_{\text{start\_max}}$ (es. `74°C`), Alimentazione AC su laptop, stima durata $\le 85\%$ della deadline.

### Fase B — Policy HITL Utente (`magma-core`)
```toml
[hitl]
auto_accept_max_minutes = 30
min_reward_usdt_per_hour = 1.50
max_gpu_temp_celsius = 82
require_ac_power = true
allowed_tiers = ["Open", "Verified", "Privacy"]
```
- Se la durata stimata è `<= 30 min` e rispetta il compenso minimo → **Auto-Accept** e `claimTask()`.
- Altrimenti → prompt esplicito **HITL** all'utente con stima minuti di impegno del PC, temperatura attesa e payout netto in USDt.

---

## 6. Trust Networks, Privacy Tiers & Tokenomics USDt

| Tier | Accesso Worker | Garanzie Privacy & Verifica | Fee Split Tipica (W / Op / St / Pr) |
| :--- | :--- | :--- | :---: |
| **0 — Open Pool** | Aperto | Workload pubblici/sintetici, spot-check + ridondanza | `85% / 6% / 6% / 3%` |
| **1 — Verified Staked** | Vetting Operatore + storico | SLA garantito, stake vincolato, verifica deterministica | `80% / 9% / 8% / 3%` |
| **2 — Privacy / Audited** | Peer selezionati/certificati | Controllo rigoroso dei peer, audit privacy, alta copertura | `75% / 12% / 10% / 3%` |

### Simulazione Distribuzione su 10,00 USDt (Tier Verified)
- **Compute Worker:** `8,00 USDt` (**80%**)
- **Trust Network Operator (Trusted Advisor):** `0,90 USDt` (**9%**)
- **Pool Staking USDt (Self-Bond + Delegatori):** `0,80 USDt` (**8%**)
- **Gas L2 & Tesoreria Protocollo (`magma.crypto`):** `0,30 USDt` (**3%**)

### Paletti di Sicurezza Economica
1. **Self-Bond Minimo (*First-Loss*):** almeno `15%` dello stake totale del Trust Network.
2. **Capacity Cap:** escrow attivo massimo pari al `50%` dello stake totale (sovra-collateralizzazione `2:1`).
3. **Unbonding Period:** `7 giorni` con quote ancora esposte a slashing fino al ritiro effettivo.
4. **Ecosystem Bounty Vault:** finanzia solo *cottimi utili reali* con cap giornaliero e *auto-tapering* sulla domanda commerciale.

---

## 7. Modello Subscription Flessibile & Specializzazione dei Trust Network

Per conciliare la UX moderna degli agenti AI (quota mensile di **Compute Units** + crediti extra a consumo) con la sostenibilità del lavoro a cottimo, ogni **Trust Network Owner** definisce liberamente il proprio catalogo di `SubscriptionPlan` on-chain (`createSubscriptionPlan`):

- **Specializzazione delle reti:**
  - *Esempio — Network "Consumer Chat & Code":* Piano Starter `10 USDt / 30gg` (`10.000 CU`, top-up `1,20 USDt / 1.000 CU`), accetta `InteractiveChat` (peso `1x`) e `CodingAgent` (peso `5x`).
  - *Esempio — Network "Heavy Forge" (zero chat):* Piano Studio `250 USDt / 30gg` (`400.000 CU`, `min_job_cu = 5.000`), accetta **solo** `BatchInference` (`4x`), `LoraTraining` (`20x`) e `Multimodal` (`10x`). Le richieste di chat o troppo piccole vengono rifiutate nativamente.
- **Gestione del Breakage & Ricavi Ricorrenti (MRR):**
  - I fondi degli abbonamenti e dei top-up confluiscono nel `subscriptionPool` del Trust Network nello smart contract.
  - Il Trust Network finanzia **Cottimi Batch** o **Cottimi di Turno/Servizio** (es. blocchi da 30 min di inferenza attiva) tramite `dispatchSubscriptionTask()`: alla chiusura verificata, l'intero importo (inclusa la capacità prepagata non consumata dagli utenti) viene distribuito con lo stesso identico split **`80% Worker / 9% Operatore / 8% Staker / 3% Protocollo`**.

---

## 8. Roadmap MVP (con percorso guidato in Rust)

- **Milestone 1 — Fondamenta Rust (`magma-core` + `magma-telemetry`):** creazione del Cargo Workspace, tipi di dominio (macchina a stati, policy HITL, simulatore tokenomics) e lettura **reale live della tua RTX 3070** via `nvidia-smi` con primo flusso HITL da terminale.
- **Milestone 2 — Smart Contract & Test (`MagmaComputeEscrow.sol`):** test automatizzati dell'intero ciclo da `10 USDt`, delega staking, slashing first-loss e Bounty Vault con Foundry/Anvil.
- **Milestone 3 — End-to-End Magma + QVAC + WDK:** collegamento tra `magma-trust-node`, `magma-worker` (esecuzione su QVAC) e `MagmaComputeEscrow` su testnet locale Anvil.
