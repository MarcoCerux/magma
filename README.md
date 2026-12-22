<p align="center">
  <a href="https://magmafoundry.org">
    <img src="site/assets/logo-wordmark.svg" alt="MAGMA — Built for Tether QVAC + WDK" width="380" />
  </a>
</p>

# MAGMA — Open Compute & AI Agent Execution Layer

**Decentralized Compute, Trust & Autonomous Agent Execution Layer for Tether QVAC + WDK**

[![Magma CI](https://github.com/MarcoCerux/magma/actions/workflows/ci.yml/badge.svg)](https://github.com/MarcoCerux/magma/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Version: v0.9.0-freemium-pool](https://img.shields.io/badge/Version-v0.9.0--freemium--pool-ff5722.svg)](https://github.com/MarcoCerux/magma/releases)
[![Rust Tests: 46/46](https://img.shields.io/badge/Rust%20pure--std-46%2F46%20PASS-00c4a7.svg)](Cargo.toml)
[![Foundry Tests: 20/20](https://img.shields.io/badge/Foundry%20Solidity-20%2F20%20%2B%20512%20Fuzz%20PASS-00c4a7.svg)](foundry.toml)
[![Audit Pack: EIP-170 Ready](https://img.shields.io/badge/Audit%20Pack-23%2C893%20B%20EIP--170%20Ready-00c4a7.svg)](docs/AUDIT-PACK-v0.9.0.md)
[![MCP: 2025-03-26](https://img.shields.io/badge/MCP-2025--03--26%20Dual--Transport-6f42c1.svg)](plugins/magma-compute/README.md)
[![Stack: Tether QVAC + WDK](https://img.shields.io/badge/Tether-QVAC%20%2B%20WDK%20USDt-26a17b.svg)](docs/WHITEPAPER-magma-protocol.en.md)
[![Live Site](https://img.shields.io/badge/Live%20Pilot-magmafoundry.org-00c4a7.svg)](https://magmafoundry.org)
[![Watch Comic Explainer](https://img.shields.io/badge/Watch-80s%20Comic%20Explainer-ff5722.svg)](https://magmafoundry.org/comic-video/)
[![GitHub Discussions](https://img.shields.io/badge/Community-GitHub%20Discussions-2ee5ca.svg)](https://github.com/MarcoCerux/magma/discussions)

> **Unite GPUs. Run Open AI. Earn Real USDt.** Zero speculative tokens. 100% USDt settlement. Real Yield from verified AI compute. Apache-2.0 Open Source.

> **Open-Source Public Good (Zero Founder Coin):** MAGMA is built independently as open infrastructure — **no VC funding, no native speculative token, and not designed to enrich founders**. The `3%` protocol split in `MagmaComputeEscrow.sol` is earmarked strictly as a transparent on-chain public-good treasury for external security audits, open-source contributor bounties, and the `Ecosystem Bounty Vault`. Looking for **co-builders** ([Good First Issues](https://github.com/MarcoCerux/magma/issues) · [Discussions](https://github.com/MarcoCerux/magma/discussions)) and **PC/GPU/server node hosts** — or [watch our 80s Ember & Flux comic explainer](https://magmafoundry.org/comic-video/).

---

## Why Magma?

**Magma** turns idle consumer and workstation GPUs into verifiable, privacy-preserving AI compute networks settled natively in **USDt** — bridging **Tether QVAC** (local GPU/edge AI inference), **Tether WDK** (self-custodial BIP-39 & ERC-4337 Gasless EVM wallets), and **Holepunch** (NAT-friendly P2P transport) through a pure-`std` **Rust** core and **Solidity `^0.8.24`** (`SafeERC20`) smart contracts.

- **Kaizen Atomic Piecework (*Cottimo Atomico*):** Workers are paid **only** for formally claimed, deadline-met, cryptographically verified compute (`Open -> Claimed -> Submitted -> Settled`). Zero payout for unsolicited or abandoned jobs.
- **100% USDt Real Yield (`80/9/8/3%` + `40/30/27/3%` Breakage):** Pro-rata Compute Unit (CU) settlement directly from escrowed subscription passes, Zero-Gas **Worker Vault** (`redeem`, `restake`, `autoStake`), and end-of-epoch breakage redistribution.
- **Strict Anti-Model-Downgrade (`HTTP 503`) & Anti-Sybil P2P:** Live `nvidia-smi` + AC power Hardware Passports (`+15%` VRAM margin), EIP-191 signed 5-second heartbeats, automatic multi-worker failover, deterministic spot-checks with `Quarantined` / `slashForFraud()` hooks, and *Human-in-the-Loop (HITL)* thermal guardrails (`<= 74°C`).
- **Four Role-Isolated Product Surfaces:** `Magma App` (`/app`, 0 local GPU), `Magma Staking Portal` (`/stake`, 100% browser), `Magma Worker Desktop` (`/worker`, signed QVAC + GPU daemon), and `Magma Trust Node` (`/operator`, 24/7 GPU-less Linux Docker container).
- **Market-Calibrated Pricing & Operator Plan Studio (`/operator`):** `10 USDt = 200,000 CU` (`$0.05/1M` Class S, `$0.20/1M` Class M, `$0.60/1M` Class L, `$1.50/1M` Class XL) with on-chain subscription plan creation & toggling.
- **Freemium Unified Network (`Try Free 8 GB Network`) & Weighted Fair Routing:** Rate-limited Class S/M Free Tier (`0 USDt`), self-funded on-chain `freeTierPool` (`0–10%` active / `0–25%` breakage) paying `70%` Free CU + `30%` Conversion Bonus, anti-self-farming HMAC routing, and SWRR + Warm-VRAM `1.5x` + Sub-Linear Stake Boost (`cap 2.0x`).
- **Mainnet Solvency Hardening:** `2:1` global collateral cap + per-epoch expiry breakage buckets (`23,893 / 24,576 B` EIP-170).
- **Native Agent Harness & Google Antigravity Ready:** Drop-in OpenAI-compatible `/v1/*` gateway for **Cline, Aider, Continue, LangGraph, CrewAI, OpenHands** + official **Google Antigravity Plugin (`plugins/magma-compute/`)** & Dual-Transport **MCP (`2025-03-26`)** server.

---

## System Architecture

```mermaid
flowchart TB
    subgraph L1["Layer 1 — Agent Harnesses & 4 Role-Isolated Product Surfaces"]
        AG["Google Antigravity / Claude Code / Cursor\n(plugins/magma-compute + MCP 2025-03-26)"]
        OA["Cline / Aider / Continue / LangGraph / OpenHands\n(OpenAI Drop-In /v1/chat/completions)"]
        SUR["4 Product Surfaces (Strict WDK Key Isolation)\n/app (Client) | /stake (Staker) | /worker (GPU) | /operator (VPS)"]
    end

    subgraph L2["Layer 2 — Off-Chain Trust Node & Multi-Worker P2P Mesh (0 Gas / Message)"]
        TN["Magma Trust Node H24 (Rust pure-std / Node.js)\nEIP-191 Heartbeats, Model-Aware Routing, Failover, Spot-Checks, CU Metering"]
        WK["Magma Worker Daemon (GPU Node)\nHardware Passport (nvidia-smi + AC), HITL Guard, Holepunch Relay"]
        TN <-->|"EIP-191 5s Heartbeat + P2P Inference"| WK
    end

    subgraph L3["Layer 3 — Tether QVAC Dual-Engine Inference (Consumer + Enterprise)"]
        QVAC["Tether QVAC (@qvac/sdk 0.24.0) + Tether QVAC Grid (C++ H100/B300)\nGemma 4 E4B/31B, Qwen 3/3.5/3.8 + QVAC Psy (MedPsy, TranslatePsy, VisionPsy)"]
        GPU["Gaming/Consumer GPUs (8–24 GB) & Idle Datacenter H100/B300\n(Class S 1x | Class M 4x | Class L 12x | Class XL 30x CU)"]
        QVAC --> GPU
    end

    subgraph L4["Layer 4 — EVM L2 Settlement & Trust Layer (USDt + Tether WDK)"]
        WDK["Tether WDK (@tetherto/wdk-wallet-evm + ERC-4337)\nBIP-39 Self-Custodial & Zero-ETH Safe Smart Accounts"]
        ESC["MagmaComputeEscrow.sol (Solidity 0.8.24 + SafeERC20)\n2:1 Over-Collateralization, >=15% First-Loss Self-Bond, Pro-Rata CU, Vault, Breakage"]
        WDK --> ESC
    end

    AG <-->|"Streamable HTTP POST /mcp or Stdio"| TN
    OA <-->|"OpenAI SSE/JSON + X-Magma-* Receipts"| TN
    SUR <-->|"Isolated Role APIs & NDJSON Stream"| TN
    WK --> QVAC
    TN --> WDK
    WK --> WDK
    SUR --> WDK
```

---

## Multi-Tier Model Catalog & Tether QVAC Psy Vertical Networks (`11` Models)

Magma natively unlocks **specialized vertical Trust Networks** powered by the **Tether QVAC Psy** family alongside general-purpose and frontier open-weight tiers — every model strictly guarded by **Anti-Model-Downgrade (`HTTP 503`)** and weighted Compute Unit (CU) settlement in USDt:

### Tether QVAC Psy Specialized Verticals (Native in `@qvac/sdk@0.24.0`)

| QVAC Psy Model | SDK Preset ID | Hardware Tier | Domain Vertical | Status |
| :--- | :--- | :---: | :--- | :---: |
| **MedPsy 4B** | `HEALTHCARE_4B_MEDICAL_Q4_K_M` | `Class M • 4x CU` | Healthcare, clinical reasoning & medical triage | Active (`v0.6.1`) |
| **TranslatePsy 4B** | `TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M` | `Class M • 4x CU` | High-accuracy translation across 19+ languages | Active (`v0.6.1`) |
| **VisionPsy Nano 460M** | `VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M` | `Class S • 1x CU` | Ultra-fast edge multimodal vision & OCR | Active (`v0.6.1`) |
| **TranscribePsy 250M** & **BotPsy 0.8B** | *(QVAC Psy Roadmap)* | `Class S • 1x CU` | Edge speech-to-text & native agentic tool-calling | Roadmap |

### General-Purpose & Frontier Open-Weight Tiers (`11`-Model Catalog)

| Hardware Class | CU Multiplier | Target GPU VRAM | Models Supported (Strict Anti-Model-Downgrade `HTTP 503`) |
| :--- | :---: | :---: | :--- |
| **Class S (Edge / Fast)** | `1x CU` | `2–4 GB` | `Qwen 3 0.6B` (`QWEN3_600M_INST_Q4`), `VisionPsy Nano 460M` |
| **Class M (Laptop / Desktop GPU)** | `4x CU` | `8–16 GB` | **`Gemma 4 E4B` (`GEMMA4_4B_MULTIMODAL_Q4_K_M`, default)**, `Qwen 3.5 9B`, `Qwen 3 8B` (`Fast / Deep Thinking`), `Qwen 3 4B`, `MedPsy 4B`, `TranslatePsy 4B` |
| **Class L (Workstation)** | `12x CU` | `24–48 GB` | `Gemma 4 31B`, `Qwen 3.8 27B` |
| **Class XL (Cluster / Sharded)** | `30x CU` | `128+ GB` | `Qwen 3.8 Flash-Next 177B MoE` / `Qwen 3.5 397B` |

---

## Live Verified Testnets (Zero Vaporware)

Every contract below is live, verified, and tested end-to-end with real **Tether WDK** BIP-39 / ERC-4337 transactions (`6/6` E2E TXs passing on both chains):

| Network | Chain ID | `MockUSDT` (6 decimals) | `MagmaComputeEscrow` (`SafeERC20`) | Verified E2E Pro-Rata Settle TX | Notes |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **Ethereum Sepolia (L1)** | `11155111` | `0x73d0b93c58657c6013ccaa5b0dfc456ba3965945` | `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4` | `0x092632a32789c1052e0f0a1c688439a7ff48852fea537a2bccdb2718823624f4` | `6/6` WDK BIP-39 E2E verified |
| **Arbitrum Sepolia (L2)** | `421614` | `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78` | `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D` (`v0.9.0`) | `0x1abd7ad858f9e2455c3271baac5a06f49ddf9f4c018da90edd1181d0d7b13684` | `configureFreeTier` `0xa1f18cec…`, `freeTierPool = 0.03 mUSDt` (`3%`), deploy gas `0.00065 ETH`; Safe ERC-4337 `#0`: `0x9611551F9c3eB30e8DB1b41ADD1e855ec1E3dE9e` |

---

## 60-Second Quickstarts

### 1. Google Antigravity Plugin (Auto-Discovered MCP)

This repository includes `.agents/plugins.json` pointing directly to `plugins/magma-compute/`. Open the repo in **Google Antigravity** while Magma Console runs on `http://127.0.0.1:7710` (or point `plugins/magma-compute/mcp_config.json` to any remote Trust Node `https://<node>/mcp`).

- **Dual-Transport MCP (`2025-03-26`):** Streamable HTTP (`POST /mcp`) for local or remote VPS nodes, plus zero-stdout-pollution Stdio (`node qvac-runtime/magma-mcp-server.mjs`) for Claude Code / Cursor / Windsurf.
- **5 Native MCP Tools:** `magma_get_network_status`, `magma_list_models`, `magma_run_inference`, `magma_check_balances_and_vault`, `magma_run_spot_check`.

### 2. Drop-In OpenAI-Compatible `/v1/*` Gateway (Cline, Aider, Continue, LangGraph, CrewAI, OpenHands)

Point any OpenAI-compatible coding agent or framework to `http://127.0.0.1:7710/v1`:
- **Default Class M Model:** `GEMMA4_4B_MULTIMODAL_Q4_K_M` (**Gemma 4 E4B**) + **`QWEN3_8B_INST_Q4_K_M`** (`reasoning_effort: "low"` Fast `/no_think` vs `"high"` Deep `/think`).
- **Hard Anti-Model-Downgrade:** Requesting an unsupported heavy model (e.g. `gemma4-31b` on an 8 GB GPU) returns strict **`HTTP 503`** — never a silent downgrade.
- **Transparent Receipts:** Every response includes `X-Magma-Model-Class`, `X-Magma-Thinking-Mode`, `X-Magma-CU-Used`, `X-Magma-Estimated-USDt`, and `X-Magma-Anti-Downgrade` headers.

```bash
# Example: Aider connected to a local or remote Magma Trust Network
OPENAI_API_BASE=http://127.0.0.1:7710/v1 \
OPENAI_API_KEY=magma-local \
aider --model openai/GEMMA4_4B_MULTIMODAL_Q4_K_M
```

### 3. Local Console on Arbitrum Sepolia L2 (`EOA` or `ERC-4337 Gasless Fail-Loud`)

Magma enforces **Zero Silent Fallback**: you explicitly select either EOA mode or ERC-4337 Gasless Safe Smart Account mode (which fails loud if Paymaster sponsorship is misconfigured):

```powershell
# Clone the official repository
git clone https://github.com/MarcoCerux/magma.git && cd magma

# Generate your non-custodial Tether WDK BIP-39 .env.arbitrum-sepolia (zero keys printed to stdout)
node qvac-runtime/wdk-keygen.mjs --network arbitrum-sepolia

# Launch on Arbitrum Sepolia L2 (explicit EOA mode or ERC-4337 Gasless fail-loud mode)
powershell -ExecutionPolicy Bypass -File scripts/start-arbitrum-sepolia.ps1 -Mode eoa
# or:
powershell -ExecutionPolicy Bypass -File scripts/start-arbitrum-sepolia.ps1 -Mode gasless

# Or run 100% locally with Anvil EVM (no testnet funds required)
powershell -ExecutionPolicy Bypass -File scripts/start-magma.ps1
```

Open `http://127.0.0.1:7710/` for the **Role Launcher** (`/app`, `/stake`, `/worker`, `/operator`).

### 4. Trust Network Operator VPS (24/7, Zero GPU) & GPU Worker Onboarding (`< 3 min`)

```bash
# Deploy a 24/7 Magma Trust Node on any GPU-less Linux VPS via Docker
docker compose -f docker-compose.operator.yml up -d

# Guided GPU Worker Onboarding (< 3 minutes) — Linux / macOS
bash scripts/onboard-worker.sh
```

```powershell
# Guided GPU Worker Onboarding (< 3 minutes) — Windows
powershell -ExecutionPolicy Bypass -File scripts/onboard-worker.ps1

# Verify the complete QA regression gate (Rust 46/46 + Foundry 20/20 + Node 13/13 + i18n 258/258)
powershell -ExecutionPolicy Bypass -File scripts/qa-regression.ps1
```

---

## Open-Source Contributor Tracks

Magma is `Apache-2.0` community infrastructure. We welcome contributors across four high-impact engineering tracks:

1. **Rust P2P & Consensus (`crates/`):** Native Holepunch/Hyperswarm transport in `magma-core::p2p`, migrating `magma-ledger` to native `alloy` RPC with full V2 parity, and deterministic logprobs/seed spot-checks.
2. **Solidity & ERC-4337 (`contracts/`, `qvac-runtime/wdk-gasless.mjs`):** Multisig/timelock governance hardening, slashing challenge windows, and ERC-4337 / EIP-7702 USDt Paymaster integrations on Arbitrum & L2s.
3. **Agent Harnesses & MCP (`qvac-runtime/`, `plugins/magma-compute/`):** Extending the OpenAI `/v1/*` bridge, MCP (`2025-03-26`) tools, and building the native **`Magma Kaizen Harness`** for self-funding sandboxed Coding Bounties.
4. **Class L / XL GPU Workers & Founding Operators:** Testing and calibrating heavy workstation/cluster models (**`Gemma 4 31B`**, **`Qwen 3.8 27B`**, **`Qwen 3.5 397B MoE`**) and launching independent 24/7 Trust Networks via Docker.

See [CONTRIBUTING.md](CONTRIBUTING.md) and our [Trust Network Operator / Class L-XL GPU Application Template](.github/ISSUE_TEMPLATE/trust_network_operator.md) to jump in.

---

## Documentation

- **GitHub Repository:** [https://github.com/MarcoCerux/magma](https://github.com/MarcoCerux/magma)
- **Official Whitepaper v1.0:** [English](docs/WHITEPAPER-magma-protocol.en.md) | [Italiano](docs/WHITEPAPER-magma-protocol.md)
- **External Security Audit Pack (`RM-08`):** [docs/AUDIT-PACK-v0.9.0.md](docs/AUDIT-PACK-v0.9.0.md)
- **Operator Production Guide:** [docs/OPERATOR-VPS-GUIDE.md](docs/OPERATOR-VPS-GUIDE.md)
- **Worker Pilot Onboarding (`< 3 min`):** [docs/WORKER-PILOT-ONBOARDING.md](docs/WORKER-PILOT-ONBOARDING.md)
- **Google Antigravity & MCP Plugin:** [plugins/magma-compute/README.md](plugins/magma-compute/README.md)
- **Contributing Guide:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Security Policy & Threat Model:** [SECURITY.md](SECURITY.md)
- **Code of Conduct:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **License:** [Apache License 2.0](LICENSE)
