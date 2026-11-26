# MAGMA (`magma.crypto`) — Official Open-Source Whitepaper

**Decentralized Compute, Trust & Autonomous Agent Execution Layer for Tether QVAC + WDK**

> Italian edition: [WHITEPAPER-magma-protocol.md](./WHITEPAPER-magma-protocol.md)

- **Whitepaper Version:** `v1.0`
- **Verified Codebase & Testnet Baseline:** `v0.6.1-qvac-psy` (`35/35` Rust, `8/8` Foundry, `12/12` Node + MCP & OpenAI Gateway unit suites, 11-Model Multi-Tier Catalog + Tether QVAC Psy, Ethereum Sepolia L1 & Arbitrum Sepolia L2 Live)
- **Open-Source Repository:** [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma) (`Apache-2.0`, Zero Speculative Tokens, 100% USDt)
- **Author / Voice:** Co-Founder & Principal Architect — Magma Protocol (`magma.crypto`)
- **Date:** 2026-11-26

---

## Executive Abstract

Artificial intelligence is rapidly becoming the cognitive infrastructure of the modern world, yet its underlying compute substrate remains concentrated in the hands of a few centralized hyperscalers. **Magma (`magma.crypto`)** is an open-source (`Apache-2.0`) protocol that builds the **Compute & Trust Layer** on top of **Tether QVAC** (local GPU/edge AI inference), **Tether WDK** (self-custodial BIP-39 and ERC-4337 Gasless EVM wallets), and **Holepunch** (NAT-friendly P2P transport).

Unlike first-generation DePIN networks anchored to inflationary tokens with no organic demand, Magma adopts a radically disciplined economic thesis: **zero speculative governance tokens, 100% native USDt settlement (6 decimals)**, **Real Yield** generated strictly from verified useful computational work, and **Kaizen Atomic Piecework (*Cottimo Atomico*)** — *zero payout for unsolicited, incomplete, or expired work*.

The protocol cleanly decouples four distinct participants across **4 separate product surfaces with strict per-role WDK key isolation**:
1. **`Magma App`** (AI & Agent client users, zero local GPU required, Zero-ETH onboarding via ERC-4337).
2. **`Magma Staking Portal`** (Delegated USDt Stakers providing `2:1` over-collateralization in exchange for *Real Yield*).
3. **`Magma Worker Desktop`** (consumer and workstation GPU owners safeguarded by live thermal telemetry and *Human-in-the-Loop* policy controls).
4. **`Magma Trust Node`** (24/7 operators running on GPU-less Linux VPS infrastructure, acting as economic guarantors backed by `>= 15%` *First-Loss Self-Bond*).

Beyond consumer chat, Magma pioneers a strategic frontier built for 2026+ AI demand: the **Agent Harness** ecosystem — implemented in **`v0.5.0-harness`** through a dual complementary model uniting a **Drop-In OpenAI-Compatible Gateway (`/v1/models`, `/v1/chat/completions`)** for open-provider harnesses (Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose), a **Dual-Transport MCP Server + Native Google Antigravity Plugin (`plugins/magma-compute/`)** for delegating decentralized GPU compute from frontier agentic IDEs (Google Antigravity, Claude Code, Cursor), and the blueprint for the native **`Magma Kaizen Harness`** to execute deterministic sandboxed *Coding Bounties* (`cargo test` / `forge test` / `pytest`) with atomic USDt settlement.

This whitepaper is not a theoretical pitch: every mechanism, equation, and interface presented here is anchored to the running **`v0.6.1-qvac-psy`** baseline at [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma), featuring an 11-model multi-tier catalog (including the vertical **Tether QVAC Psy** family) and backed by the live `v0.4.1-l2-pilot` contracts already deployed and verified end-to-end on both **Ethereum Sepolia (`11155111`)** and **Arbitrum Sepolia (`421614`)**.

---

## Manifesto — Freedom Compute

> *"Bitcoin returned monetary sovereignty to the individual. USDt brought dollar stability to hundreds of millions of unbanked people worldwide. The next frontier of digital freedom is cognitive compute."*

Today, anyone holding a smartphone or a laptop faces an artificial trade-off: either surrender every prompt, source code repository, and internal document to the data centers of three centralized AI cloud monopolies — paying opaque subscriptions exposed to censorship, *silent model downgrades*, and vendor lock-in — or remain locked out of frontier AI models simply because you do not own a multi-thousand-dollar GPU workstation.

Across the globe, millions of capable GPUs (RTX laptops, creative workstations, local rigs) sit idle 70–90% of the day. Connecting this dormant hardware to anyone who needs AI inference is not merely a networking challenge: it is a challenge of **verifiable trust**, **hardware safety**, and **sound economic incentives**.

**Magma exists to build *Freedom Compute*:** an open, non-custodial marketplace free of rent-seeking intermediaries and casino tokenomics, where:
- mobile users and AI agent developers pay in **USDt** strictly for what they consume, without ever having to understand or hold ETH for gas;
- GPU owners earn **80% of the value generated** while protecting their hardware with inviolable thermal and power guardrails;
- network operators put **their own first-loss capital on the line (*skin in the game*)** to backstop SLA quality, privacy, and zero fraud;
- the entire protocol stays **`Apache-2.0` Open Source forever**, publicly auditable and impossible to capture.

---

## 1. The Problem: The Cloud AI Monopoly & The Failure of DePIN Tokens

Global AI infrastructure currently suffers from three structural fractures that no existing solution addresses simultaneously.

### 1.1 The Extractive Cloud AI Monopoly
1. **Privacy Asymmetry & Censorship Risk:** every prompt, proprietary codebase, or autonomous agent loop traverses centralized servers in plaintext under unilateral Terms of Service, opaque retention policies, and abrupt account suspension risk.
2. **Execution Opacity (*Silent Model Downgrade*):** centralized API providers offer zero cryptographic proof that an inference response was produced by the flagship model you paid for (e.g., 31B/70B) rather than a cheaper quantized or distilled fallback routed silently during peak load.
3. **One-Sided Subscription Economics (Extractive *Breakage*):** in flat 20 USD/month AI subscriptions, unused monthly quota (*breakage*) is captured 100% by the centralized provider instead of rewarding the compute infrastructure keeping capacity online.

### 1.2 Why Pure Local Inference (QVAC Alone) Is Not Enough
**Tether QVAC** brilliantly solves private, intermediary-free local AI execution directly on your own hardware. Yet local-only runtimes face a hard physical ceiling:
- a smartphone or thin ultrabook **cannot locally run** 8B, 31B, or 300B+ parameter models for multi-step coding agents or LoRA fine-tuning;
- bridging a stranger's GPU to a remote smartphone immediately surfaces the hardest problems of open distributed systems: **How do you verify the remote node did not silently swap in a weaker model? How do you prevent a worker from abandoning a 40-minute job halfway through? How do you protect a home PC from thermal throttling or uneconomical micro-transactions?**

### 1.3 The Structural Collapse of Inflationary DePIN Tokens
The first wave of "Decentralized AI / DePIN" networks attempted to solve cold-start supply by printing a volatile native token to subsidize idle GPU nodes. That design produces a predictable death spiral:
1. **Mercenary Supply & Zero Organic Demand:** nodes join solely to farm inflationary emissions and immediately dump tokens onto secondary markets (*chronic sell pressure*).
2. **Enterprise & Accounting Friction:** no CFO, software engineer, or everyday mobile user wants to acquire and hold a volatile speculative token just to pay for a coding agent session.
3. **Regulatory Exposure:** promising passive yield funded by token emissions on idle capital triggers severe regulatory classification risks (MiCA / securities).

**Magma's design conclusion is unambiguous:** a decentralized compute network survives long term **only when settled in real stable currency (USDt)**, driven by **useful demand-paid work**, and secured by **explicit economic collateral**.

---

## 2. Strategic Thesis: The Last Mile of Tether QVAC + WDK + USDt

Magma does not compete with Tether — it serves as its **natural protocol complement**, delivering the economic and trust last mile across the three core pillars of the Tether/Holepunch stack:

1. **Tether QVAC (`@qvac/sdk`):** deterministic local AI execution across consumer and workstation GPUs (GGUF/quantized inference, native token counting, live `thinkingDelta` / `contentDelta` streaming).
2. **Tether WDK (`@tetherto/wdk-wallet-evm` & `@tetherto/wdk-wallet-evm-erc-4337`):** self-custodial BIP-39/BIP-44 wallet infrastructure and **ERC-4337** Account Abstraction (Safe Smart Account v0.3.0 + EntryPoint v0.7 + Paymaster) enabling true **Zero-ETH onboarding**.
3. **Holepunch (NAT-Friendly P2P Transport):** outbound-only relay transport abstraction (`HolepunchRelay`) allowing residential GPUs behind consumer routers and firewalls to serve workloads without manual port forwarding.

### Why USDt + Real Yield + Zero-ETH Changes the Equation

| Dimension | Legacy DePIN Model | Magma Architecture (`magma.crypto`) |
| :--- | :--- | :--- |
| **Unit of Account & Settlement** | Volatile, inflationary native token | **100% USDt** (6 decimals, Mainnet-ready `SafeERC20`) |
| **Source of Yield** | Inflationary token printing | **100% Real Yield** from verified useful compute fees (`80/9/8/3%` + Breakage `40/30/27/3%`) |
| **Regulatory Profile (MiCA-friendly)** | High risk (passive interest / token issuance) | Payment for real computational work and SLA collateralization (*collateralized service fee*) |
| **End-User Onboarding** | Buy ETH + bridge + manage gas | **Zero-ETH Onboarding** via WDK ERC-4337 Paymaster on EVM L2 (e.g., Arbitrum) |
| **Cold-Start Bootstrapping** | Permanent subsidies for idle GPUs | **Ecosystem Bounty Vault** strictly for real *useful work* with automatic **Auto-Tapering** |
| **GPU Owner Protection** | Opaque 24/7 background daemon | **Pre-Flight Hardware/Thermal Guard + HITL Policy** (auto-accept or explicit human consent) |

### 2.1 Native Tether QVAC Psy Family & Vertical Trust Networks (11-Model Multi-Tier Catalog)

A flagship synergy introduced in **`v0.6.1-qvac-psy`** is native support for the specialized **Tether QVAC Psy** model family (shipped directly inside `@qvac/sdk@0.24.0`), unlocking domain-specialized **Vertical Trust Networks** monetized pro-rata in **USDt via Tether WDK**:

- **Active QVAC Psy Verticals (`@qvac/sdk@0.24.0`):**
  - **`MedPsy 4B`** (`HEALTHCARE_4B_MEDICAL_Q4_K_M`, `Class M • 4x CU`): privacy-preserving clinical reasoning and medical triage.
  - **`TranslatePsy 4B`** (`TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M`, `Class M • 4x CU`): high-accuracy neural translation across 19+ languages.
  - **`VisionPsy Nano 460M`** (`VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M`, `Class S • 1x CU`): ultra-lightweight edge multimodal vision and OCR.
  - **QVAC Psy Roadmap:** **`TranscribePsy 250M`** (edge speech-to-text) and **`BotPsy 0.8B`** (native agentic tool-calling).
- **Complete Multi-Tier Catalog (`11` Models, Strict Anti-Model-Downgrade `HTTP 503`):**
  - **Class S (`1x CU`, 2–4 GB):** `Qwen 3 0.6B` (`QWEN3_600M_INST_Q4`), `VisionPsy Nano 460M`.
  - **Class M (`4x CU`, 8–16 GB):** **`Gemma 4 E4B`** (`GEMMA4_4B_MULTIMODAL_Q4_K_M`, default), `Qwen 3.5 9B`, `Qwen 3 8B` (`Fast / Deep Thinking`), `Qwen 3 4B`, `MedPsy 4B`, `TranslatePsy 4B`.
  - **Class L (`12x CU`, 24–48 GB):** `Gemma 4 31B`, `Qwen 3.8 27B`.
  - **Class XL (`30x CU`, 128+ GB Cluster/Sharded):** `Qwen 3.8 Flash-Next 177B MoE` / `Qwen 3.5 397B`.

---

## 3. Four-Layer System Architecture & Four Separate Products

A non-negotiable architectural invariant of Magma is the **strict boundary between the Off-Chain and On-Chain planes**:
- **Off-Chain Plane (Real-Time, 0 TX & 0 Gas per Message):** QVAC AI execution, token-by-token NDJSON streaming (`Fast / Deep Thinking`), live `nvidia-smi`/AC telemetry, EIP-191 signed P2P heartbeats, model-aware routing, multi-worker failover, and spot-checks.
- **On-Chain Plane (`MagmaComputeEscrow.sol` on EVM L2):** economic collateral (First-Loss Self-Bond, Delegated Stake), subscription pass custody (`subscriptionPool`), atomic task state machine, pro-rata CU settlement, Worker Vault, and end-of-epoch Breakage.

### 3.1 The 4 Product Surfaces & Strict Per-Role WDK Key Isolation

Starting with release `v0.2.2-surfaces`, Magma abandons monolithic developer consoles in favor of **4 distinct standalone products**, each with its own distribution channel, hardware footprint, and **strictly isolated WDK key perimeter (one WDK key per role; no surface exposes actions or secrets belonging to another role)**:

| Surface / Product | Role & Persona | Packaging & Distribution | Local Preview | Hardware Footprint | On-Chain Actions & WDK Key Scope |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **1. `Magma App`** | AI & Agent Client Consumer | PWA WebApp (`app.magma.crypto`) + iOS/Android | `/app` | **0 GPU / 0 QVAC downloads** | **`client` WDK key ONLY** (ERC-4337 Gasless): TN Directory, `subscribe()`, `topUpSubscription()`, streaming Chat/Code. |
| **2. `Magma Staking Portal`** | Delegated USDt Staker | 100% Browser WebApp (`stake.magma.crypto`) | `/stake` | **0 installation** (Browser + WDK/Web3) | **`staker` WDK key ONLY**: Self-Bond/Uptime/APY analytics, `delegateStake()`, `claimStakerRewards()`, `requestUnbonding()` (7d), `withdrawUnbonded()`. |
| **3. `Magma Worker Desktop`** | GPU Compute Worker | Signed Desktop Installer `.exe`/`.dmg`/`.AppImage` | `/worker` | **Dedicated GPU** + Tether QVAC bundle + `magma-worker` | **`worker` WDK key ONLY** (local encrypted keystore): `nvidia-smi`/AC telemetry, HITL, `claimTask()`, `submitResult()`, Worker Vault (`redeem`, `restake`, `autoStake`). |
| **4. `Magma Trust Node`** | 24/7 Host / Operator (*Trusted Advisor*) | Docker Image (`Dockerfile` + `docker-compose.operator.yml`) / Linux `systemd` binary (`~15–25 MB`) + Admin UI | `/operator` | **24/7 Linux VPS with 0 GPU required** | **`operator` WDK key ONLY** (server keystore/HSM): `registerTrustNetwork()`, `createSubscriptionPlan()`, `setWorkerApproval()`, `dispatchSubscriptionTask()`, `verifyAndSettleProRata()`, `settleEpochBreakage()`. |

### 3.2 Multi-Surface Architecture & Off-Chain / On-Chain Boundary Diagram

```mermaid
flowchart TB
    subgraph SURFACES["Layer 1 — 4 Separate Products with Strict Per-Role WDK Key Isolation"]
        subgraph S1["1. Magma App (app.magma.crypto | PWA / Mobile | /app)"]
            APP["Client AI & Agent UI (0 GPU / 0 QVAC)\nTN Directory, USDt Pass, Fast/Deep Streaming"]
            K_CLI["WDK Key: CLIENT ONLY\n(ERC-4337 Safe Smart Account Gasless)"]
            APP --- K_CLI
        end

        subgraph S2["2. Magma Staking Portal (stake.magma.crypto | Browser | /stake)"]
            STK["Staker Dashboard (0 Installation)\nSelf-Bond, Uptime, Real Yield APY Metrics"]
            K_STK["WDK Key: STAKER ONLY\n(Browser WDK / Web3 Wallet)"]
            STK --- K_STK
        end

        subgraph S3["3. Magma Worker Desktop (.exe / .dmg / .AppImage | /worker)"]
            WKD["Desktop App + magma-worker + Auto-Updater\nnvidia-smi / AC, HITL Policy, Worker Vault"]
            K_WRK["WDK Key: WORKER ONLY\n(Local Encrypted Keystore)"]
            WKD --- K_WRK
        end

        subgraph S4["4. Magma Trust Node (Docker 24/7 / Linux systemd ~15-25 MB | /operator)"]
            TNO["Operator Admin UI + magma-trust-node (0-GPU VPS)\nP2P Mesh, Model-Aware Routing, CU Metering"]
            K_OP["WDK Key: OPERATOR ONLY\n(Server Keystore / HSM)"]
            TNO --- K_OP
        end
    end

    subgraph OFFCHAIN["Layer 2 & 3 — Off-Chain Plane (0 TX / 0 Gas per Message)"]
        TN_ENG["Trust Node 24/7 Router (Rust / Node.js)\nEIP-191 Heartbeat Registry, Failover, Spot-Check"]
        WK_ENG["Tether QVAC Engine (@qvac/sdk 0.24.0)\nQwen 3 8B/4B/0.6B, Gemma 4 4B on Local GPU"]
    end

    subgraph ONCHAIN["Layer 4 — On-Chain Settlement & Trust Layer (EVM L2 + USDt SafeERC20)"]
        ESC["MagmaComputeEscrow.sol (Solidity 0.8.24)\n- Trust Networks & Self-Bond (>= 15% First-Loss)\n- Delegated Staking (2:1 Cap, 7-Day Unbonding)\n- Kaizen Tasks & Pro-Rata CU Settlement\n- Worker Vault (Redeem / Restake / Auto-Stake)\n- Epoch Breakage (40/30/27/3%) & Bounty Vault"]
    end

    APP <-->|"Encrypted Prompts & NDJSON Stream (0 Gas)"| TN_ENG
    TNO --- TN_ENG
    WKD --- WK_ENG
    TN_ENG <-->|"EIP-191 5s Heartbeat, Holepunch Relay & Inference"| WK_ENG

    K_CLI -->|"subscribe(), topUpSubscription()\n(Zero-ETH Paymaster)"| ESC
    K_STK -->|"delegateStake(), claimStakerRewards()\nrequestUnbonding(), withdrawUnbonded()"| ESC
    K_WRK -->|"claimTask(), submitResult()\nredeem / restake / setWorkerAutoStake()"| ESC
    K_OP -->|"registerTrustNetwork(), createSubscriptionPlan()\nsetWorkerApproval(), dispatchSubscriptionTask()\nverifyAndSettleProRata(), settleEpochBreakage()"| ESC
```

### 3.3 Verified Production Stack (`v0.6.1-qvac-psy`)

1. **Pure-`std` Rust Workspace (`7` crates, `0` external Cargo dependencies, `edition 2021`, `rustc 1.100.0`):**
   - `magma-core`: pure deterministic domain logic (`task.rs`, `tokenomics.rs`, `policy.rs`, `models.rs`, `subscription.rs`, `net_http.rs`, `p2p.rs`, `updater.rs`). Instant builds, zero third-party supply-chain attack surface.
   - `magma-telemetry`: live GPU acquisition via `nvidia-smi` + Windows AC power verification via WMI `Win32_Battery`.
   - `magma-ledger`: BIP-39 aligned EVM ledger adapter mirroring on-chain accounting rules.
   - `magma-qvac`: `ComputeBackend` trait and pure-Rust HTTP client targeting the local QVAC sidecar.
   - `magma-worker`, `magma-trust-node`, `magma-chat`: ultra-lightweight native binaries (zero garbage collector, minimal RAM footprint while the GPU runs AI workloads).
2. **Solidity `0.8.24` Smart Contracts (`via_ir = true`, `optimizer_runs = 200`, Foundry `1.10.0`):**
   - `MagmaComputeEscrow.sol` (1,197 lines) with custom `nonReentrant` guard, **low-level `SafeERC20`** fully compatible with Tether USDt Mainnet's non-standard void return, 2-step governance transfer (`proposeGovernance` / `acceptGovernance`), and `minBreakageInterval` epoch protection.
3. **AI & Wallet Runtime (`qvac-runtime`, OpenJS-signed Node.js `v22.23.5`):**
   - **`@qvac/sdk 0.24.0`** + **`@qvac/cli 0.19.0`**: **11-model** multi-tier catalog with **`Gemma 4 E4B`** (`GEMMA4_4B_MULTIMODAL_Q4_K_M`) as the Class M default, vertical **Tether QVAC Psy** models (`MedPsy 4B`, `TranslatePsy 4B`, `VisionPsy Nano 460M`), `Qwen 3.5 9B` / `Qwen 3 8B/4B/0.6B` with dynamic **`Fast` (`/no_think`) vs `Deep Thinking` (`/think`)** sublevels over live NDJSON streaming (`thinkingDelta` / `contentDelta`), plus Workstation/Cluster tiers (`Gemma 4 31B`, `Qwen 3.8 27B`, `Qwen 3.8 Flash-Next 177B MoE`) strictly guarded by Anti-Model-Downgrade `HTTP 503`.
   - **`@tetherto/wdk-wallet-evm 1.0.0-beta.27`** + **`@tetherto/wdk-wallet-evm-erc-4337 1.0.0-beta.26`**: non-custodial BIP-39 signing, deterministic Safe Smart Account `v0.3.0` derivation (`EntryPoint v0.7` `0x0000000071727De22E5E9d8BAf0edAc6f37da032`), sponsored and ERC-20 USDt Paymaster support, fail-fast `.env` validation, and dynamic feature flags driven by `workspace/CLIENT_CONFIG_MATRIX.yaml`.

---

## 4. Kaizen Protocol, Tokenomics & Mathematical Formulation

All financial accounting in Magma executes in unsigned 6-decimal integers (**micro-USDt**, $1\,\text{USDt} = 10^6\,\mu\text{USDt}$, basis-point denominator $\text{BPS} = 10{,}000$), eliminating floating-point drift between Rust (`magma-core::tokenomics`) and Solidity (`MagmaComputeEscrow.sol`).

### 4.1 Atomic Piecework State Machine (Kaizen Pull & Completion)

Magma enforces strict Kaizen atomicity: a worker earns payout **if and only if** it formally claims the task (`claimTask`), submits `resultHash != 0x0` before the `deadline` (`5 min <= leaseDuration <= 24 h`), and passes Operator verification. Unsolicited submissions or missed deadlines are rejected on-chain with **0 USDt payout**.

```mermaid
stateDiagram-v2
    [*] --> Open: createTask / dispatchSubscriptionTask / dispatchBountyTask
    Open --> Cancelled: cancelOpenTask (100% refund to requester / pool / bounty)
    Open --> Claimed: claimTask (check approvedWorkers if tier != Open, sets deadline)
    Claimed --> Open: reclaimExpiredTask (timestamp > deadline -> 0 payout, abandonedTasks++)
    Claimed --> Submitted: submitResult (assigned worker only, <= deadline, resultHash != 0)
    Submitted --> Settled: verifyAndSettle / verifyAndSettleProRata (operator only)
    Submitted --> Slashed: slashForFraud (governance only)
    Settled --> Slashed: slashForFraud (governance only)
```

### 4.2 Weighted Compute Units (CU) Metering & Pro-Rata Settlement

Every request consumes **weighted Compute Units** computed authoritatively on the server (`computeAuthoritativeCu` / `calculate_weighted_cu`) from actual QVAC token counts, workload type ($w_{\text{workload}}$), and model hardware class ($m_{\text{class}}$):

$$\text{CU}_{\text{req}} = T_{\text{tokens}} \cdot w_{\text{workload}} \cdot m_{\text{class}}$$

where:
- **Workload Weights (`WorkloadKind`, on-chain bitmask):** `InteractiveChat = 1x`, `BatchInference = 4x`, `CodingAgent = 5x`, `Multimodal = 10x`, `LoraTraining = 20x`.
- **Model Class Multipliers (`ModelClass`):** `Class S (EdgeFast, 2–4 GB) = 1x`, `Class M (LaptopGpu, 8–12 GB) = 4x`, `Class L (Workstation, 24–48 GB) = 12x`, `Class XL (ClusterSharded, 128+ GB) = 30x`.

When closing a subscription-funded session (`SubscriptionPool`), the smart contract executes `verifyAndSettleProRata(taskId, R_used)`, settling **strictly the USDt fraction proportional to executed Compute Units** and returning all unused escrow directly back into the Trust Network's `subscriptionPool`:

$$R_{\text{used}} = \left\lfloor P_{\text{pass}} \cdot \frac{\min(\text{CU}_{\text{used}}, \text{CU}_{\text{quota}})}{\text{CU}_{\text{quota}}} \right\rfloor, \qquad R_{\text{returned}} = R_{\text{escrow}} - R_{\text{used}}$$

*Verified live example on Sepolia & Arbitrum Sepolia:* on a Starter Pass priced at $P_{\text{pass}} = 10.00\,\text{USDt}$ ($10{,}000\,\text{CU}$ $\Rightarrow 1{,}000\,\mu\text{USDt/CU}$), a session consuming $1{,}000\,\text{CU}$ settles exactly $R_{\text{used}} = 1.00\,\text{USDt}$ and returns $9.00\,\text{USDt}$ safely to `subscriptionPool` for the remainder of the billing cycle.

### 4.3 Active Fee Split (`80/9/8/3%`) & O(1) Real Yield Accounting

On every settled amount $R_{\text{used}}$, the escrow applies the Trust Tier split (`Open`: `85/6/6/3%`, `Verified`: `80/9/8/3%`, `Privacy`: `75/12/10/3%`, subject to the hard invariants $b_W \ge 5{,}000$ and $b_W + b_O + b_S + b_P = 10{,}000$ with $b_P = 300$):

$$P_W = \left\lfloor \frac{R_{\text{used}} \cdot b_W}{10{,}000} \right\rfloor, \quad P_O = \left\lfloor \frac{R_{\text{used}} \cdot b_O}{10{,}000} \right\rfloor, \quad P_S = \left\lfloor \frac{R_{\text{used}} \cdot b_S}{10{,}000} \right\rfloor, \quad P_P = R_{\text{used}} - P_W - P_O - P_S$$

The Staker share $P_S$ is allocated pro-rata between the Operator's *Self-Bond* ($S_{\text{self}}$) and active delegated stake ($S_{\text{del,act}}$) in $O(1)$ gas complexity via an accumulator `accRewardPerShare` scaled by $10^{18}$:

$$Y_{\text{self}} = \left\lfloor P_S \cdot \frac{S_{\text{self}}}{S_{\text{self}} + S_{\text{del,act}}} \right\rfloor, \qquad \Delta\text{accRewardPerShare} = \left\lfloor \frac{(P_S - Y_{\text{self}}) \cdot 10^{18}}{Q_{\text{active}}} \right\rfloor$$

### 4.4 End-of-Epoch Breakage (`40% / 30% / 27% / 3%`)

Unlike centralized AI clouds, Magma redistributes unused monthly subscription quota ($B_{\text{epoch}}$, protected by `minBreakageInterval`) transparently on-chain via `settleEpochBreakage()` to reward active worker loyalty, staker liquidity, and 24/7 network uptime:

$$B_W = 0.40 \cdot B_{\text{epoch}}, \qquad B_S = 0.30 \cdot B_{\text{epoch}}, \qquad B_O = 0.27 \cdot B_{\text{epoch}}, \qquad B_P = B_{\text{epoch}} - B_W - B_S - B_O$$

The worker loyalty pool $B_W$ is distributed across active workers $i \in \{1, \dots, n\}$ proportionally to verified Compute Units delivered during the epoch ($w_i$):

$$B_{W,i} = \left\lfloor B_W \cdot \frac{w_i}{\sum_{j=1}^{n} w_j} \right\rfloor$$

### 4.5 Zero-Gas Worker Vault & Auto-Stake Flywheel

To eliminate per-task ERC-20 transfer overhead, both $P_W$ and breakage bonuses $B_{W,i}$ are routed through `_creditWorkerOrAutoStake`:
- **Vault Mode (`workerAutoStake == false`):** credits accumulate in `workerVaultBalance[networkId][worker]`. Workers withdraw accumulated earnings in a single transaction whenever desired (`redeemWorkerEarnings`) or manually convert them into delegated stake (`restakeWorkerEarnings`).
- **Auto-Stake Flywheel (`workerAutoStake == true`):** whenever the operator's minimum Self-Bond ratio allows, worker earnings **automatically compound into Delegated Stake**, turning active Compute Workers into yield-bearing Stakers earning an additional `8%` active + `30%` breakage yield.

### 4.6 `2:1` Trust Networks, First-Loss Slashing Cascade & Bounty Auto-Tapering

Every Trust Network is bound by four hard on-chain economic invariants:

1. **Operator Skin-in-the-Game (Minimum `15%` Self-Bond):**
   $$S_{\text{self}} \ge 0.15 \cdot (S_{\text{self}} + S_{\text{delegated}})$$
2. **`2:1` Over-Collateralization (`50%` Active Capacity Cap):**
   $$V_{\text{escrow,active}} \le 0.50 \cdot (S_{\text{self}} + S_{\text{delegated}})$$
3. **First-Loss Slashing Cascade & 7-Day Unbonding:**
   Upon proven fraud or SLA breach causing damage $D$ (`slashForFraud(taskId, extraPenalty)`), slashing depletes the **Operator's Self-Bond first** and touches delegated stakers (including shares undergoing the `7 days` unbonding period) **only for any residual overflow**:
   $$\text{Slash}_{\text{self}} = \min(D, S_{\text{self}}), \qquad \text{Slash}_{\text{del}} = \min\big(D - \text{Slash}_{\text{self}},\; S_{\text{delegated}}\big)$$
4. **Ecosystem Bounty Vault with Auto-Tapering:** sponsors (open-source foundations, Tether ecosystem partners, or AI labs) fund `fundBountyVault()` to dispatch *real useful-work bounties* (synthetic datasets, open LoRA weights, Coding Bounties) bounded by `dailyCap`, `minNetworkStake`, and **automatic tapering**:
   $$\text{Bounty Dispatch Allowed} \iff V_{\text{commercial,day}} < V_{\text{autoTaperLimit}} \;\land\; \text{spentToday} + R \le \text{dailyCap}$$
   Once organic commercial volume sustains a network, subsidies halt automatically inside the smart contract.

---

## 5. Hardware Safety, Multi-Worker P2P & Anti-Sybil Defense

Decentralizing AI compute over heterogeneous consumer and workstation hardware demands defense-in-depth from silicon to software distribution — fully implemented and verified in `v0.3.0-p2p` and `v0.4.0-pilot`.

### 5.1 Hardware Passport Auto-Discovery, Anti-Model-Downgrade & HITL Thermal Guard

On startup and every 5 seconds in daemon mode, each Worker queries the physical GPU (`nvidia-smi --query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu` plus AC power status) and publishes an automated **`CapabilityProfile`**:
- **`+15%` VRAM Safety Headroom:** a model is eligible only if $\text{VRAM}_{\text{free}} \ge \lceil 1.15 \cdot \text{VRAM}_{\text{model}} \rceil$. If the PC owner opens a game or 3D tool consuming VRAM, the worker dynamically downgrades its advertised capability on the very next heartbeat.
- **HITL Thermal Guard (`HitlPolicy`):** pre-flight automatically rejects offers if running on battery (`require_ac_power = true`), if $T_{\text{GPU}} > 74^\circ\text{C}$ (Rust HITL start threshold; $78^\circ\text{C}$ live routing ceiling), if estimated runtime exceeds 85% of the lease deadline, or if hourly compensation falls below the user's floor. Jobs under 30 min auto-accept (`AutoAccept`); longer jobs require explicit human approval (`AskHuman`).
- **Hard Anti-Model-Downgrade Guard (`HTTP 503`):** if a client requests a `Class L` model (e.g., `GEMMA4_31B`, 21+ GB VRAM) and no online worker meets the hardware requirement, the Trust Node **explicitly rejects the request with `HTTP 503`** rather than silently downgrading to a `Class S/M` model.

### 5.2 EIP-191 Signed Heartbeats, Multi-Worker Failover & Holepunch Blind Relay

Across `crates/magma-core/src/p2p.rs` and `qvac-runtime/p2p-mesh.mjs`, every Worker authenticates its identity and live telemetry via an **EIP-191 (`personal_sign`)** signature using its WDK key over a canonical byte-identical message format shared between Rust and Node.js:

```text
magma-hb:v1|{worker_lower}|{endpoint}|{gpu}|{vram_free_mib}|{temp_c}|{ac_power}|{tok_per_sec}|{models_csv}|{timestamp_secs}|{nonce}|{transport_mode}
```

- **Anti-Replay Protection:** maximum clock skew window `MAX_HEARTBEAT_SKEW_SECS = 120s`, **strictly monotonic per-worker nonces**, and a `180s` peer TTL.
- **Multi-Worker Routing & Automatic Failover:** routing scores combine calibrated throughput, thermal headroom, and spot-check reputation (`MAX_SPOT_CHECK_BONUS = 10.0`). If a worker overheats (`> 78°C`), expires its TTL, or drops offline, the Trust Node transparently fails over to the next eligible healthy worker in the same `ModelClass`.
- **NAT-Friendly Transport Abstraction (`TransportKind`):** supports both `direct-http` (LAN/public endpoints) and **`holepunch-relay`** (`relay_url`, `peer_id`) for outbound-only connectivity from residential PCs behind NAT/firewalls without port forwarding.

### 5.3 Anti-Sybil Telemetry & Deterministic Spot-Checks

To neutralize Sybil attacks and silent model substitution, `PeerRegistry` enforces two continuous validation layers:
1. **Anti-Sybil Hardware Telemetry:** immediately rejects physically impossible telemetry (`vram_free_mib > vram_total_mib`, throughput above `MAX_PLAUSIBLE_TOK_PER_SEC = 2000.0 tok/s` on consumer nodes) and detects **duplicate `hardware_fingerprint` identifiers across distinct wallet addresses**, preventing a single GPU from masquerading as multiple independent nodes.
2. **Deterministic Spot-Check & `slashForFraud()` Hook:** Trust Nodes issue deterministic challenges against advertised models; any verification failure transitions the offending worker immediately into **`Quarantined`** status (removing it from routing) and flags **`slash_candidate`** to trigger on-chain `slashForFraud()`.

### 5.4 Supply-Chain Security: Signed CI/CD & Atomic Auto-Updater with Rollback

Native binary distribution for `Magma Worker Desktop` and `Magma Trust Node` (`v0.4.0-pilot`) runs through a hardened release pipeline (`.github/workflows/release.yml`, `scripts/package-release.ps1`, `crates/magma-core/src/updater.rs`, `qvac-runtime/release-updater.mjs`):
- **Authenticode EV/OV Code Signing (Windows CI hook)** to eliminate antivirus heuristic false positives on native Rust executables.
- **EIP-191 Signed Release Manifest + `SHA256SUMS`:** canonical format identical across Rust and Node.js:
  ```text
  magma-release:v1|{version}|{channel}|{platform}|{artifact_name}|{sha256_lower}|{url}
  ```
- **SemVer Anti-Downgrade & Atomic Rollback:** the auto-updater rejects equal or older versions, validates both the EIP-191 signature and the 64-hex SHA-256 digest, and performs an atomic binary swap with **automatic rollback** to the previous binary if post-swap self-verification fails.

---

## 6. Agent Harness Strategy & Developer Ecosystem

If 2023–2025 was the era of occasional human chat, **2026+ is the era of autonomous Agent Harnesses**: multi-step coding, refactoring, codebase analysis, research loops, and structured tool-use workflows that consume **10x–100x more tokens** than conversational chat.

Agent Harnesses are the **primary growth engine for Magma's North Star Metric (*Weekly Settled Verified CU*)**: they produce structured, repeatable compute blocks that map naturally onto Kaizen Atomic Piecework and pro-rata USDt settlement. To capture this demand with zero developer friction, Magma executes a **dual-track Agent Harness strategy**.

### 6.1 Track A — Dual Harness Integration Model (`v0.5.0-harness`): OpenAI Drop-In & Google Antigravity MCP Plugin

Developers should never have to rewrite their agentic stack to adopt decentralized compute. However, not all Agent Harnesses operate the same way: open-provider harnesses allow swapping out the entire LLM backend, whereas frontier agentic IDEs rely on their native cloud orchestrator model and extend capabilities through **MCP (Model Context Protocol)** and **native Plugins**. To serve the entire ecosystem with engineering precision, **`v0.5.0-harness`** implements **two complementary architectural patterns**:

#### Pattern A — LLM Provider Drop-In (`/v1/models`, `/v1/chat/completions`)
Built for *open-provider* harnesses (**Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose**), where Magma **replaces the cloud LLM provider 100%** via `qvac-runtime/openai-bridge.mjs` exposed by `qvac-runtime/magma-console-server.mjs`:
- **Full OpenAI Wire Compatibility:** `GET /v1/models` and `POST /v1/chat/completions` supporting both **SSE streaming (`stream: true`)** and synchronous JSON responses (`stream: false`).
- **Reasoning Control & Anti-Downgrade:** direct mapping of `reasoning_effort` onto Qwen 3 native sublevels (`Fast /no_think` vs `Deep /think`), strict **Anti-Model-Downgrade (`HTTP 503`)** enforcement whenever local GPU VRAM cannot satisfy the requested model, and authoritative server-side CU metering.
- **Transparent HTTP Header Receipts (`X-Magma-*`):** every response returns verifiable session and accounting headers (`X-Magma-Task-Id`, `X-Magma-Worker-Class`, `X-Magma-CU-Used`, `X-Magma-Result-Hash`), enabling **one-line `base_url` integration** and pro-rata USDt settlement with zero corporate credit cards or vendor lock-in.

#### Pattern B — Decentralized GPU Compute Offloading via MCP & Google Antigravity Plugin (`plugins/magma-compute/`)
Built for frontier agentic IDEs such as **Google Antigravity** (where the primary orchestrator remains Antigravity's frontier cloud model) as well as **Claude Code** and **Cursor**: rather than forcing replacement of the orchestrator brain, Magma operates as an on-demand **verifiable decentralized GPU co-processor**:
- **Native Google Antigravity Plugin (`plugins/magma-compute/`):** auto-discovered in the workspace via **`.agents/plugins.json`**, surfacing Magma compute capabilities directly inside the agent's native toolset with zero manual plumbing.
- **Dual-Transport MCP Server:**
  1. **Streamable HTTP (`POST /mcp`, MCP spec `2025-03-26`):** hosted directly on the Magma server / 24/7 Trust Node for instant connectivity even to remote Linux VPS nodes without running local sidecar processes.
  2. **Local Stdio (`qvac-runtime/magma-mcp-server.mjs`):** JSON-RPC transport over standard I/O for local desktop clients, IDEs, and CLI pipelines.
- **5 Native MCP Tools Exposed to the Agent:**
  1. `magma_get_network_status` — inspects Trust Network health, online P2P peers, staked collateral, and active profile.
  2. `magma_list_models` — lists catalog models, CU multipliers, required VRAM, and live hardware eligibility (Anti-Downgrade).
  3. `magma_run_inference` — offloads private inference, batch analysis, or GPU subtasks to the Trust Network with `Fast / Deep Thinking` control and pro-rata CU accounting.
  4. `magma_check_balances_and_vault` — queries live on-chain USDt balances, `subscriptionPool`, and `Worker Vault` via Tether WDK.
  5. `magma_run_spot_check` — executes deterministic Anti-Downgrade / Anti-Sybil verification across network workers.

The Google Antigravity agent thus orchestrates high-level architectural reasoning while autonomously delegating private inference, batch analysis, Anti-Sybil verification, and GPU jobs onto a Magma Trust Network, settling usage pro-rata in USDt via Tether WDK.

### 6.2 Track B — Native `Magma Kaizen Harness` (Self-Sustaining Open-Source Compute)

Beyond serving third-party harnesses, Magma introduces the blueprint for the **`Magma Kaizen Harness`**: an open-source agent runtime built *natively* around Kaizen Atomic Piecework and deterministic verification.

In generic text generation, evaluating output quality is subjective. In **Software Engineering & Formal Verification**, however, verification is **objective and deterministic**: code either compiles or it fails; `cargo test`, `forge test`, and `pytest` either pass 100% or fail; linters and secret scanners either exit `0` or reject the patch.

```mermaid
flowchart LR
    SPEC["1. Issue / Task Spec\n(Base Git Commit + Acceptance Tests\n+ specHash + USDt Escrow)"]
    EXEC["2. Multi-Step QVAC Execution\n(Magma Kaizen Harness on GPU Worker\nEdit, Tool-Use, Deep Thinking Loop)"]
    SAND["3. Deterministic QA Sandbox\n(Isolated: cargo test / forge test /\npytest / Secret & Lint Gate)"]
    PROOF["4. Cryptographic Proof Bundle\n(Git Patch Diff + Test Transcript\n+ resultHash = keccak256)"]
    SETTLE["5. Atomic USDt Settlement\n(verifyAndSettle / Pro-Rata\n80% Worker / 9% Op / 8% St / 3% Pr)"]

    SPEC -->|"claimTask() + Lease"| EXEC
    EXEC -->|"Candidate Patch"| SAND
    SAND -->|"FAIL (retry within lease)"| EXEC
    SAND -->|"PASS 100%"| PROOF
    PROOF -->|"submitResult(taskId, resultHash)"| SETTLE
```

#### The Flywheel: Open Source Funding Its Own Evolution
By connecting the **`Magma Kaizen Harness`** to the **`Ecosystem Bounty Vault`** inside `MagmaComputeEscrow.sol`, Magma unlocks a self-sustaining model for open-source engineering:
- maintainers of Rust, Solidity, Python, or AI repositories (including Magma itself) publish **Coding Bounties** paired with deterministic acceptance test suites and escrowed USDt rewards;
- decentralized GPU Workers run the `Magma Kaizen Harness` autonomously during idle hours, iterating inside isolated sandboxes until every test turns green;
- only when the full deterministic suite passes and the cryptographic bundle is verified does the worker sign `submitResult()` and receive atomic USDt settlement (**0 payout** for broken PRs or spam).

The **Ecosystem Bounty Vault** therefore never subsidizes wasted cycles: it converts network bootstrapping directly into **real bug fixes, regression tests, QVAC benchmarks, and verified open-source modules**.

---

## 7. Verified Execution Status (`v0.6.1-qvac-psy`, Zero Vaporware)

Magma rejects speculative vaporware whitepapers. Every core component described above — including the 11-model multi-tier catalog with **Tether QVAC Psy**, the OpenAI `/v1/*` Gateway, the Dual-Transport MCP Server, the native Google Antigravity Plugin, and live public GitHub Actions CI at [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma) — is implemented, Git-versioned, certified by our one-command regression gate (`scripts/qa-regression.ps1`), and backed by the live `v0.4.1-l2-pilot` contracts publicly verifiable on two EVM testnets.

### 7.1 Certified Engineering & QA Metrics (`v0.6.1-qvac-psy`)

| Verified Indicator | Live Value (`v0.6.1-qvac-psy`) | Verification Source |
| :--- | :---: | :--- |
| **Rust Unit Test Suite (pure-`std`, 0 external deps)** | **`35 / 35` PASS** | `cargo test --workspace` + GitHub Actions CI (`rust`) |
| **Foundry Smart Contract Suite (`solc 0.8.24`)** | **`8 / 8` PASS** | `forge test` + GitHub Actions CI (`solidity`) |
| **Node.js Runtime Suite (WDK, ERC-4337, P2P, Updater, MCP, OpenAI & QVAC Psy)** | **`12 / 12` PASS** | `scripts/qa-regression.ps1` + GitHub Actions CI (`node-and-harness`) |
| **Multi-Tier Model Catalog + Tether QVAC Psy** | **`11` models (`Class S/M/L/XL`)** | `Gemma 4 E4B` default + `MedPsy` / `TranslatePsy` / `VisionPsy` → `Qwen 3.8 177B` |
| **Bilingual Localization (`IT` / `EN`)** | **`187 / 187` symmetric keys** | `web/locales/it.json` & `web/locales/en.json` |
| **Completed Kaizen Cards (PDCA)** | **`16 / 16` (`KZ-001` → `KZ-016`)** | `workspace/LIVING_ROADMAP.md` & `workspace/KAIZEN_BOARD.md` |
| **Hardcoded Secrets / Private Keys in Runtime** | **`0` (Secret Scanner PASS)** | `scripts/qa-regression.ps1` + CI (`security-hygiene`) |
| **Guided Pilot Worker Onboarding** | **`< 3 minutes`** | `scripts/onboard-worker.ps1`, `scripts/onboard-worker.sh` |

### 7.2 Live Public Testnet Deployments & Verified Transactions

| EVM Network | Chain ID | Contract / Artifact | Verified Live Address / TX Hash | Operational Notes |
| :--- | :---: | :--- | :--- | :--- |
| **Ethereum Sepolia** | `11155111` | `MockUSDT` (6 dec) | `0x73d0b93c58657c6013ccaa5b0dfc456ba3965945` | Deployed via `DeployTestnetMagma.s.sol` |
| **Ethereum Sepolia** | `11155111` | `MagmaComputeEscrow` | `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4` | SafeERC20 + 2-Step Governance + Breakage Guard |
| **Ethereum Sepolia** | `11155111` | 1st E2E Pro-Rata Settle TX | `0x092632a32789c1052e0f0a1c688439a7ff48852fea537a2bccdb2718823624f4` | `6/6` Tether WDK BIP-39 TXs verified |
| **Arbitrum Sepolia (L2)** | `421614` | `MockUSDT` (6 dec) | `0xDD0e2ccD94a2CF799A6cf7bc7AcFFab4b7f5D4e1` | Full L2 deployment (`14/14` TXs) |
| **Arbitrum Sepolia (L2)** | `421614` | `MagmaComputeEscrow` | `0x8be5B00a06C5B90361D26eC86ba287D52d25e74a` | Total full-stack deploy gas cost: **`0.00064 ETH`** |
| **Arbitrum Sepolia (L2)** | `421614` | 1st L2 E2E Pro-Rata Settle TX | `0x53fb24583638b4cae9ce0a2e087e8628e8f9e88b37cb6ea67cb43fa674c7ce7d` | `6/6` Tether WDK TXs verified (`Worker Vault: 0.80 mUSDt`) |
| **Arbitrum Sepolia (L2)** | `421614` | Safe ERC-4337 Account `#0` | `0x9611551F9c3eB30e8DB1b41ADD1e855ec1E3dE9e` | `SafeAccountV0_3_0` / EntryPoint v0.7 + Candide Paymaster V3 (`0x8b1f6cb5...`) |

---

## 8. Roadmap to L2 Mainnet & Call for Open-Source Builders

### 8.1 Concise Execution Roadmap

| Phase | Milestone | Key Objectives & Exit Criteria |
| :--- | :--- | :--- |
| **Completed ✅** | **`v0.1.0-mvp` → `v0.6.1-qvac-psy`** (`RM-01` → `RM-07` + OSS Launch & QVAC Psy) | Pure-`std` Rust core (`35/35`), SafeERC20 Escrow (`8/8`), 4 isolated product surfaces, Tether WDK BIP-39 + ERC-4337 Safe Accounts (Zero Silent Fallback), EIP-191 P2P + Anti-Sybil + Spot-Check, OpenAI `/v1/*` Gateway + Dual-Transport MCP Server + Google Antigravity Plugin (`plugins/magma-compute/`), public GitHub launch (`https://github.com/MarcoCerux/magma`) with live CI, 11-model multi-tier catalog + **Tether QVAC Psy**, and live contracts on Ethereum Sepolia (`11155111`) & Arbitrum Sepolia (`421614`). |
| **NOW** | **`RM-06` — External Pilot Execution** | Activate sponsored Zero-ETH Paymaster on Arbitrum Sepolia, onboard first **5–10 independent Workers, Clients & Stakers** (`< 3 min`), validate North Star Metric in production conditions (`>= 1,000,000 CU/week` pilot target), and enable production EV/OV Authenticode signing. |
| **NEXT** | **`RM-08` — Security Audit & L2 Mainnet (`USDt / USDT0`)** | Independent smart-contract audit of `MagmaComputeEscrow.sol` (multisig/timelock governance + slashing challenge window), migrate Rust ledger to native `alloy` RPC, launch on L2 Mainnet (Arbitrum / USDT0) with **Ecosystem Bounty Vault** auto-tapering active and open the public Trust Network Directory. |
| **LATER** | **Class L/XL, `Magma Kaizen Harness` & TEE Privacy Pools** | Workstation/Cluster models (`31B–304B`, `12x–30x CU`), native **`Magma Kaizen Harness`** for self-funding Coding Bounties, and **Tier 2 Privacy Pools** powered by Trusted Execution Environments (NVIDIA Confidential Computing / Intel TDX) with privacy-preserving inference verification. |

### 8.2 Call for Open-Source Builders & Founding Network Operators (`Apache-2.0`)

Magma is engineered to become neutral, public, community-owned compute infrastructure. We are actively welcoming **four high-impact contributor profiles** starting Day 1:

1. **Core Rust, P2P & Cryptography Engineers:** evolve native Holepunch/Hyperswarm transport inside `magma-core::p2p`, migrate `magma-ledger` to native `alloy` RPC with full V2 parity, and harden deterministic logprobs/seed spot-checks.
2. **Agent Harness & MCP Ecosystem Builders:** build the **Drop-In OpenAI/MCP Compute Bridge** for Cline, Aider, Continue, LangGraph, CrewAI, and OpenHands, and architect the deterministic sandbox for the **`Magma Kaizen Harness`**.
3. **Founding Trust Network Operators (24/7):** infrastructure operators ready to launch independent Trust Networks via Docker on GPU-less Linux VPS nodes, experiment with specialized subscription plans (*Consumer Chat & Code* vs *Heavy Forge Batch/LoRA*), and prepare for L2 Mainnet launch.
4. **Genesis Pilot Workers (GPU Owners):** NVIDIA/workstation GPU owners willing to test `< 3 min` pilot onboarding, stress-test live thermal/HITL telemetry, and help calibrate `Class S/M/L` hardware profiles.

### 8.3 Day-1 Developer Quickstart

```powershell
# 1. Clone the repository and run the full QA gate (Rust 35/35 + Foundry 8/8 + Node 12/12 + i18n 187/187)
git clone https://github.com/MarcoCerux/magma.git && cd magma
powershell -ExecutionPolicy Bypass -File scripts/qa-regression.ps1

# 2. Launch the complete local environment (Anvil EVM + 4 Surfaces /app, /stake, /worker, /operator + QVAC)
powershell -ExecutionPolicy Bypass -File scripts/start-magma.ps1

# 3. Or launch directly against Arbitrum Sepolia L2 (421614) with Tether WDK
powershell -ExecutionPolicy Bypass -File scripts/start-arbitrum-sepolia.ps1

# 4. Guided Pilot Worker Onboarding (< 3 minutes) — Windows / Linux
powershell -ExecutionPolicy Bypass -File scripts/onboard-worker.ps1
# bash scripts/onboard-worker.sh

# 5. Deploy a 24/7 Trust Network Node on a GPU-less Linux VPS
docker compose -f docker-compose.operator.yml up -d
```

For deeper operational documentation, see:
- `workspace/ARCHITECTURE.md` — System architecture audit and complete API/ABI contracts.
- `docs/OPERATOR-VPS-GUIDE.md` — Production deployment guide for 24/7 Founding Trust Network Operators.
- `docs/WORKER-PILOT-ONBOARDING.md` — `< 3 min` Worker onboarding and signature verification guide.
- `workspace/USER_JOURNEYS.md` — 3-sided UX flows and Zero-Friction service design.

---

*Magma (`magma.crypto`) — Apache-2.0 Open Source. Zero speculative tokens. 100% USDt. Freedom Compute.*
