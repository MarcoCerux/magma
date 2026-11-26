---
name: magma-compute
description: Interact with Magma Compute & Trust Networks (Tether QVAC GPU inference, Anti-Model-Downgrade checks, P2P Anti-Sybil Spot-Checks, and WDK USDt/ERC-4337 balances) via the magma-compute-mcp MCP server.
---

# Magma Compute Agent Skill

Use the `magma-compute-mcp` MCP tools whenever the user wants to inspect a Magma Trust Network node, run verified local or P2P open-weight AI inference on Tether QVAC, check on-chain USDt/Vault/Staking balances, or audit worker peers.

## Available MCP Tools

1. **`magma_get_network_status`**
   - Call first to verify that Magma Console is reachable and inspect the active CMDB profile (`internal-staging`, `sepolia-alpha`, `arbitrum-sepolia-gasless`), wallet mode (`anvil-local-cast`, `tether-wdk-bip39`, `tether-wdk-erc4337-gasless`), and online P2P worker peer count.
2. **`magma_list_models`**
   - Call before requesting a specific model to check which open-weight QVAC models (`QWEN3_8B_INST_Q4_K_M`, `QWEN3_4B_INST_Q4_K_M`, `GEMMA4_4B_MULTIMODAL_Q4_K_M`, `QWEN3_600M_INST_Q4`) are eligible on online GPUs, their VRAM budgets, and Compute Unit (CU) multipliers.
3. **`magma_run_inference`**
   - Parameters: `prompt` (required), `system` (optional), `model` (optional), `reasoning_effort` (`"low"` or `"high"`), `max_tokens` (optional).
   - **Choosing `reasoning_effort`:**
     - Use `"low"` (Fast `/no_think`, 1–2s latency, lower CU cost) for routine chat, formatting, translation, and quick code snippets.
     - Use `"high"` (Deep Thinking `/think`) only for multi-step architectural reasoning, complex debugging, or formal verification tasks.
   - **Transparency receipt:** Always report the returned `X-Magma-*` / `magma_receipt` metrics (model class, thinking mode, CU consumed, estimated USDt cost, anti-downgrade status) when summarizing paid/metered runs.
4. **`magma_check_balances_and_vault`**
   - Call before opening paid sessions or advising on staking/redeem actions to verify Client USDt balance, Worker Vault redeemable earnings, Auto-Stake flywheel status, and Delegated Staker yield/unbonding state.
5. **`magma_run_spot_check`**
   - Parameters: `worker_id` (optional), `model_class` (optional).
   - Call when auditing P2P worker integrity or verifying Anti-Sybil / Anti-Model-Downgrade compliance. A failed spot-check quarantines the peer (`slash_candidate: true`).

## Strict Protocol Rules

- **Respect Anti-Model-Downgrade (`HTTP 503`):** If `magma_run_inference` returns `HTTP 503` (`model_not_available_no_downgrade`) because a heavy Workstation model (e.g. `GEMMA4_31B`, `QWEN3_72B`) exceeds online GPU VRAM, **never** silently retry with a smaller model without asking the user first. Explain the hardware constraint clearly and list eligible models from `magma_list_models`.
- **No secret leakage:** Never ask users to paste seed phrases or private keys into chat prompts. Key management is handled strictly out-of-band via `.env*` files and `qvac-runtime/wdk-keygen.mjs`.
- **Offline fallback guidance:** If any tool returns a connection error (`ECONNREFUSED`), guide the user to start Magma Console (`scripts/start-magma.ps1`, `scripts/start-sepolia.ps1`, or `scripts/start-arbitrum-sepolia.ps1`) or point `mcp_config.json` to a remote VPS Trust Node (`https://<operator-node>/mcp`).
