## Summary

<!-- Describe what this PR changes and why it matters for Magma (magma.crypto). -->

- **Related Issue / Kaizen Card:** `#...` / `KZ-...`
- **Track:** [ ] Rust Core/P2P  [ ] Solidity/ERC-4337  [ ] Node.js Runtime/WDK  [ ] Agent Harness/MCP  [ ] Web UI/i18n  [ ] Docs/Ops

## Technical Changes

- 

## Verification & QA Checklist

- [ ] `cargo check --workspace --tests && cargo test --workspace` passes (`0` warnings/failures)
- [ ] `forge test -vv` passes
- [ ] `node --check` passes for all `qvac-runtime/*.mjs` modules (and unit tests for `openai-bridge.mjs` / `magma-mcp-server.mjs`)
- [ ] `web/locales/it.json` and `web/locales/en.json` remain 100% key-symmetric (if UI changed)
- [ ] **Security & Fail-Loud Check:** Zero hardcoded private keys, zero tracked `.env.*` files, strict `HTTP 503` Anti-Model-Downgrade preserved, zero silent ERC-4337/EOA fallback
- [ ] Relevant documentation updated (`README.md`, `docs/`, `plugins/magma-compute/`)

## Notes for Reviewers

<!-- Optional screenshots, TX hashes on Sepolia / Arbitrum Sepolia, or benchmark telemetry. -->
