# Magma Compute Plugin (`magma-compute` v0.5.0)

Official **Google Antigravity** plugin & universal **OpenAI `/v1` + MCP (`2025-03-26`)** integration for **Magma (`magma.crypto`)** — decentralized Tether QVAC GPU inference with strict Anti-Model-Downgrade enforcement, P2P Spot-Checks, and Tether WDK USDt / ERC-4337 Gasless settlement.

---

## 1. Quick Start in Google Antigravity

### Option A — Automatic Workspace Discovery (Recommended)
This repository ships with `.agents/plugins.json`:
```json
{
  "entries": [
    { "path": "plugins" }
  ]
}
```
Simply open the repository in **Google Antigravity** and ensure Magma Console is running on `http://127.0.0.1:7710`:
- Local Anvil: `.\scripts\start-magma.ps1`
- Ethereum Sepolia (Tether WDK): `.\scripts\start-sepolia.ps1`
- Arbitrum Sepolia (Zero-ETH ERC-4337 Gasless): `.\scripts\start-arbitrum-sepolia.ps1`

### Option B — Global Plugin Installation
Copy `plugins/magma-compute/` into your global Antigravity plugins directory:
- **macOS / Linux:** `~/.gemini/config/plugins/magma-compute/`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\magma-compute\`

### Option C — Connect to a Remote Operator VPS Trust Node
Edit `plugins/magma-compute/mcp_config.json` and point `url` to any remote Magma Trust Network Operator endpoint:
```json
{
  "mcpServers": {
    "magma-compute-mcp": {
      "url": "https://<your-operator-node.magma.crypto>/mcp"
    }
  }
}
```

---

## 2. Alternative Stdio MCP Mode (Claude Desktop / Cursor / Windsurf)

`qvac-runtime/magma-mcp-server.mjs` is dual-transport and supports **Stdio JSON-RPC 2.0** out of the box (zero stdout log pollution):

```json
{
  "mcpServers": {
    "magma-compute-mcp": {
      "command": "node",
      "args": ["C:/Users/ceruz/Documents/QVAC/qvac-runtime/magma-mcp-server.mjs"],
      "env": {
        "MAGMA_CONSOLE_URL": "http://127.0.0.1:7710"
      }
    }
  }
}
```

---

## 3. Drop-In OpenAI-Compatible `/v1` Gateway for Coding & Agent Harnesses

When `ff_agent_harness_gateway` is enabled, Magma exposes:
- `GET http://127.0.0.1:7710/v1/models`
- `POST http://127.0.0.1:7710/v1/chat/completions` (supports both `stream: false` and `stream: true` SSE, `reasoning_effort: "low" | "high"`, `X-Magma-*` transparency headers, and strict `HTTP 503` Anti-Model-Downgrade)

### Cline / Roo Code / Continue.dev
- **Provider:** OpenAI Compatible
- **Base URL:** `http://127.0.0.1:7710/v1`
- **API Key:** `magma-local` (or your Trust Network token)
- **Model ID:** `QWEN3_8B_INST_Q4_K_M` (alias: `qwen3-8b`, `magma-default`)

### Aider
```bash
OPENAI_API_BASE=http://127.0.0.1:7710/v1 \
OPENAI_API_KEY=magma-local \
aider --model openai/QWEN3_8B_INST_Q4_K_M
```

### LangGraph / CrewAI / OpenHands (Python)
```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:7710/v1",
    api_key="magma-local",
)

resp = client.chat.completions.create(
    model="qwen3-8b",
    messages=[{"role": "user", "content": "Explain ERC-4337 Paymasters in 3 bullets."}],
    extra_body={"reasoning_effort": "low"},
)
print(resp.choices[0].message.content)
```

---

## 4. Exposed MCP Tools
| Tool | Purpose |
| --- | --- |
| `magma_get_network_status` | Live health, CMDB profile, WDK/Gasless mode, P2P worker peer count |
| `magma_list_models` | Open-weight QVAC catalog, VRAM & CU multipliers, online GPU hardware passports |
| `magma_run_inference` | Metered inference via `/v1/chat/completions` with `X-Magma-*` CU/USDt receipt |
| `magma_check_balances_and_vault` | On-chain USDt balances, Worker Vault redeemable earnings, Staker Real Yield |
| `magma_run_spot_check` | On-demand Anti-Sybil / Anti-Model-Downgrade peer verification |
