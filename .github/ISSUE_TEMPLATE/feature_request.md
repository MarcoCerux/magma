---
name: Feature Request / Protocol RFC
about: Propose a new feature, Agent Harness integration, or protocol improvement for Magma
title: "feat(scope): <short description>"
labels: enhancement
---

## Problem Statement (Jobs-To-Be-Done)
<!-- What user, developer, GPU worker, or operator problem does this solve? -->

## Proposed Solution
<!-- Describe the architecture, API/ABI change, or UX improvement you envision. -->

## Target Track
- [ ] Rust Core / P2P / Holepunch (`crates/*`)
- [ ] Solidity Escrow / ERC-4337 / L2 Tokenomics (`contracts/*`)
- [ ] Agent Harness / OpenAI `/v1/*` / MCP / `Magma Kaizen Harness`
- [ ] 4 Product Surfaces & Localization (`web/*`)
- [ ] Class L/XL Model Support (`Gemma 4 31B`, `Qwen 3.8 27B`, `Qwen 3.5 397B MoE`, etc.)

## Security & Economic Impact
- Does this preserve **Zero Speculative Tokens / 100% USDt**?
- Does this preserve **Anti-Model-Downgrade (`HTTP 503`)**, **Zero Silent Fallback**, and **Per-Role WDK Key Isolation**?

## Acceptance Criteria
- [ ] Criterion 1
- [ ] Criterion 2
- [ ] Unit/integration tests added and verified in CI
