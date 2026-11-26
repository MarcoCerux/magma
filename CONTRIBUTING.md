# Contributing to Magma (`magma.crypto`)

Thank you for your interest in building **Freedom Compute** with us! Magma is `Apache-2.0` Open Source, engineered with strict reliability, security, and Kaizen quality discipline.

---

## 1. Prerequisites

| Tool | Required Version | Purpose |
| :--- | :--- | :--- |
| **Rust (`rustup` + `cargo`)** | Rust 2021 edition (`rustc >= 1.80`, pinned `1.100.0`) | Pure-`std` 7-crate workspace (`0` external Cargo dependencies) |
| **Foundry (`forge`, `cast`, `anvil`)** | `>= 1.0` (`solc 0.8.24`) | Solidity smart contract compilation, testing, and local EVM devnet |
| **Node.js** | `v22.x` (`v22.23.5` LTS recommended) | `qvac-runtime/` (Tether QVAC SDK, Tether WDK, OpenAI `/v1/*` Gateway, MCP Server) |
| **Git** | `>= 2.35` | Branching and Conventional Commits |
| **NVIDIA GPU + `nvidia-smi`** *(Optional)* | CUDA-capable GPU (8+ GB VRAM) | Only required for live QVAC GPU inference testing (all unit/CI tests run CPU-only!) |

---

## 2. Repository Architecture

```text
magma/
├── Cargo.toml                        # 7-crate pure-std Rust workspace
├── crates/
│   ├── magma-core/                   # Pure domain logic: Kaizen state machine, tokenomics, HITL, P2P, updater
│   ├── magma-telemetry/              # Live GPU telemetry (nvidia-smi + Windows WMI AC power)
│   ├── magma-ledger/                 # BIP-39 compatible EVM ledger adapter
│   ├── magma-qvac/                   # ComputeBackend trait + QVAC sidecar HTTP client
│   ├── magma-worker/                 # GPU Worker CLI & daemon (:7800)
│   ├── magma-trust-node/             # 24/7 Trusted Advisor routing server (:7700)
│   └── magma-chat/                   # Distributed E2E CLI client
├── contracts/
│   ├── MagmaComputeEscrow.sol        # SafeERC20 Escrow, Staking, Pro-Rata CU, Worker Vault, Breakage, Bounty
│   ├── MockUSDT.sol                  # 6-decimal ERC-20 test token
│   ├── test/MagmaComputeEscrow.t.sol # Foundry unit/integration suite
│   └── script/                       # Local Anvil & Sepolia/Arbitrum Sepolia deploy scripts
├── qvac-runtime/                     # Node.js ESM runtime: QVAC, Tether WDK, ERC-4337, OpenAI /v1, MCP Server
├── plugins/magma-compute/            # Official Google Antigravity Plugin + MCP config + Skill
├── .agents/plugins.json              # Workspace auto-discovery manifest for Google Antigravity
├── web/                              # 4 Role-Isolated Surfaces (/app, /stake, /worker, /operator) + i18n (IT/EN)
├── scripts/                          # Bootstrappers, QA regression gate, Pilot onboarding, Packaging
└── docs/                             # Official Whitepapers (EN/IT), Operator VPS Guide, Pilot Onboarding
```

---

## 3. Running the QA Regression Suite

Before opening any Pull Request, every check must pass with exit code `0`:

### Windows (One-Command Gate)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/qa-regression.ps1
```

### Linux / macOS (Cross-Platform Equivalent)
```bash
# 1. Rust workspace (35/35 unit tests)
cargo check --workspace --tests
cargo test --workspace

# 2. Solidity Foundry contracts (8/8 tests)
forge test -vv

# 3. Node.js syntax check across all 12 runtime ESM modules
for f in qvac-runtime/*.mjs; do node --check "$f"; done

# 4. Locale symmetry check (web/locales/it.json == web/locales/en.json)
node -e '
const fs = require("fs");
const it = Object.keys(JSON.parse(fs.readFileSync("web/locales/it.json","utf8"))).sort();
const en = Object.keys(JSON.parse(fs.readFileSync("web/locales/en.json","utf8"))).sort();
if (JSON.stringify(it) !== JSON.stringify(en)) throw new Error("i18n key mismatch");
console.log(`i18n parity OK: ${it.length}/${en.length} keys`);
'
```

---

## 4. Non-Negotiable Engineering Rules

1. **Zero Hardcoded Secrets or Private Keys:** Never commit `.env`, `.env.sepolia`, `.env.arbitrum-sepolia`, BIP-39 seed phrases, private keys, or Paymaster/Bundler API keys. Always use fail-fast environment loading (`qvac-runtime/config-loader.mjs`) and update `.env.example` with placeholders only.
2. **Zero Silent Fallback (Fail-Loud):**
   - **Anti-Model-Downgrade:** Never silently downgrade a requested model class (e.g., `Class L` → `Class S/M`). Always return explicit `HTTP 503`.
   - **ERC-4337 Gasless vs EOA:** Never silently fall back from ERC-4337 Paymaster mode to an EOA wallet if Paymaster sponsorship fails; always fail loud with actionable diagnostics.
3. **Strict Role Isolation:** Any API or UI change across `/app`, `/stake`, `/worker`, and `/operator` must preserve strict per-role WDK key isolation.
4. **Bilingual i18n Symmetry:** Every new UI translation key added to `web/locales/en.json` must have a matching key in `web/locales/it.json`.
5. **Pure-`std` Rust Discipline:** Keep `crates/magma-core` dependency-free unless a strong architectural RFC justifies an external crate (e.g., `alloy` migration in `magma-ledger`).

---

## 5. Pull Request Workflow & Conventional Commits

1. Fork the repository and create a feature branch from `main` (e.g., `feat/mcp-batch-tool` or `fix/p2p-heartbeat-skew`).
2. Follow **Conventional Commits** for commit messages and PR titles:
   - `feat(scope): ...` — new capability
   - `fix(scope): ...` — bug fix
   - `docs(scope): ...` — documentation updates
   - `test(scope): ...` — new or expanded tests
   - `chore(scope): ...` — CI, build, or tooling maintenance
3. Complete the Pull Request checklist (`.github/pull_request_template.md`) and ensure GitHub Actions CI (`rust`, `solidity`, `node-and-harness`, `security-hygiene`) is green.

---

## 6. Good First Issues — 4 Contributor Tracks

Looking for a high-impact place to start? Pick a track:

1. **Rust P2P & Consensus (`crates/magma-core`, `crates/magma-ledger`):**
   - Add unit tests for edge-case EIP-191 heartbeat clock skew and multi-worker tie-breaking.
   - Implement V2 pro-rata settlement and Worker Vault helpers in `magma-ledger`.
2. **Solidity & ERC-4337 (`contracts/`, `qvac-runtime/wdk-gasless.mjs`):**
   - Add fuzz/invariant Foundry tests for `MagmaComputeEscrow.sol` (2:1 capacity cap, 7-day unbonding post-slashing math).
   - Add ERC-4337 UserOperation gas estimation tests for Arbitrum Sepolia and additional EVM L2s.
3. **Agent Harnesses & MCP (`qvac-runtime/openai-bridge.mjs`, `qvac-runtime/magma-mcp-server.mjs`, `plugins/magma-compute/`):**
   - Add OpenAI `/v1/responses` compatibility or tool-calling schema adapters for Cline, Aider, and LangGraph.
   - Expand MCP tools and help build the deterministic QA sandbox for the native `Magma Kaizen Harness`.
4. **Class L / XL GPU Workers & Operator Ops (`docs/`, `scripts/`):**
   - Benchmark and calibrate VRAM/throughput profiles for **Gemma 4 31B**, **Qwen 3.8 27B**, and **Qwen 3.5 397B MoE** on workstation/cluster GPUs.
   - Add Linux `systemd` unit files or Helm/Compose templates for 24/7 Trust Network Operators.

All participants agree to uphold our [Code of Conduct](CODE_OF_CONDUCT.md).
