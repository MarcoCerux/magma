# Security Policy — Magma (`magma.crypto`)

Security, economic integrity, and non-custodial key sovereignty are foundational to Magma. Because Magma coordinates escrowed **USDt** collateral, remote GPU execution, and autonomous agent harnesses, we treat every vulnerability report with the highest priority.

---

## 1. Supported Versions

| Version | Status | Security Support |
| :--- | :--- | :---: |
| `v0.6.x` (`main`) | Active Development / OSS Launch | Supported |
| `v0.5.x` (`v0.5.0-harness`) | Previous Minor | Critical fixes backported to `main` |
| `v0.4.x` (`v0.4.1-l2-pilot`) | L2 Testnet Contracts | Supported (Testnet only) |
| `< v0.4.0` | Superseded | Unsupported |

> **Mainnet Disclaimer:** As of `v0.6.0-oss-launch`, `MagmaComputeEscrow.sol` is deployed on **Ethereum Sepolia (`11155111`)** and **Arbitrum Sepolia (`421614`)** testnets only. Do **not** deploy to Mainnet with real USDt funds until the scheduled independent external security audit (`RM-08`) is published.

---

## 2. Responsible Vulnerability Disclosure

**Please do NOT open public GitHub Issues for undisclosed security vulnerabilities.**

Instead, report vulnerabilities privately through one of the following channels:
1. **GitHub Private Vulnerability Reporting (Preferred):** Use the **"Report a vulnerability"** button in the repository's **Security** tab.
2. **Security Contact:** `security@magma.crypto` (please include a clear reproduction script or Foundry PoC, affected component/commit hash, and potential economic or privacy impact).

### Response Targets
- **Initial acknowledgment:** within **48 hours**.
- **Triage & severity assessment:** within **5 business days**.
- **Coordinated disclosure:** we work with reporters to verify patches, run full QA regressions, and credit researchers (if desired) upon release.

---

## 3. Threat Model & Implemented Security Guarantees

Magma's architecture enforces defense-in-depth across six primary threat surfaces:

| Threat Surface | Attack Vector | Implemented Magma Mitigation |
| :--- | :--- | :--- |
| **Non-Standard ERC-20 Settlement** | Tether USDt on Ethereum Mainnet omits boolean return values on `transfer` / `transferFrom`, causing naive interfaces to revert. | Low-level **`SafeERC20`** wrappers (`_safeTransfer`, `_safeTransferFrom`) in `contracts/MagmaComputeEscrow.sol` accepting either empty return data or `abi.decode(returndata, (bool)) == true`, plus custom `nonReentrant` guard, 2-step governance transfer (`proposeGovernance` / `acceptGovernance`), and `minBreakageInterval` epoch guard. |
| **Silent Model Downgrade** | A malicious worker advertises a heavy model (`Class M/L`) while secretly serving a tiny cheap model (`Class S`). | **Strict `HTTP 503` Anti-Model-Downgrade** in routing and OpenAI `/v1/chat/completions`, Hardware Passport VRAM checks (`+15%` safety margin), and **deterministic Spot-Checks** that transition failing workers to `Quarantined` and flag `slash_candidate` for `slashForFraud()`. |
| **Sybil & Replay Attacks on P2P Mesh** | Attackers clone one GPU across many wallets or replay stale cool-temperature heartbeats. | **EIP-191 signed heartbeats** (`magma-hb:v1|...`) with `120s` clock-skew window, strictly monotonic per-worker nonces, `180s` TTL, impossible-telemetry rejection (`vram_free > vram_total`, `> 2000 tok/s`), and duplicate `hardware_fingerprint` detection across distinct wallets. |
| **Silent Fee / Signer Downgrade** | An ERC-4337 gasless client silently falls back to an EOA wallet or leaks ETH/gas unexpectedly. | **Zero Silent Fallback (Fail-Loud):** `scripts/start-arbitrum-sepolia.ps1 -Mode gasless|eoa` and `qvac-runtime/wdk-gasless.mjs` strictly separate EOA and ERC-4337 Safe Smart Account execution and abort explicitly on missing Paymaster/Bundler config. |
| **Binary Supply-Chain Tampering** | Compromised download mirrors or downgrade attacks targeting `Magma Worker Desktop` / `Magma Trust Node`. | **EIP-191 signed Release Manifests** (`magma-release:v1|...`) + 64-hex **`SHA256SUMS`** verification + SemVer anti-downgrade + **atomic binary swap with automatic rollback** (`crates/magma-core/src/updater.rs`, `qvac-runtime/release-updater.mjs`) + Authenticode CI hook. |
| **Secret & Seed Phrase Leakage** | Accidental commit of BIP-39 mnemonics, private keys, or Paymaster API keys into Git or runtime logs. | All `.env` / `.env.*` files are **gitignored**, CI `security-hygiene` blocks tracked `.env.*` files and hardcoded private keys, `wdk-keygen.mjs` never prints mnemonics to stdout, and `wdk-wallet.mjs` / `wdk-gasless.mjs` redact mnemonics, private keys, and API keys from error logs. |

---

## 4. Known Pre-Mainnet Hardening Scope

Tracked transparently prior to L2 Mainnet (`RM-08`):
- Multisig + timelock ownership for `governance` on `MagmaComputeEscrow.sol`.
- Explicit dispute / challenge window on `slashForFraud()` for settled tasks.
- Migration of the Rust `magma-ledger` devnet adapter (`LocalDevAccounts` + `cast.exe`) to native `alloy` RPC with per-role encrypted keystores.
- Production EV/OV Authenticode signing certificate provisioning in `.github/workflows/release.yml`.
