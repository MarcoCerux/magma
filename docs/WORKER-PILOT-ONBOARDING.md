# GPU Worker Onboarding Guide (`< 3 min`) — MagmaFoundry (`v0.9.2`)

This guide walks **Founding 10 GPU Workers** from zero to a verified, EIP-191 signed GPU node connected live to the **MagmaFoundry EU Trust Node (`https://eu.magmafoundry.org`)** in under **3 minutes**, keeping full local control (*Human-in-the-Loop* thermal guardrails) and strict self-custodial keys via **Tether WDK BIP-39**.

- **Live Network & Try-Free Widget:** `https://magmafoundry.org`
- **EU Trust Node Telemetry:** `https://eu.magmafoundry.org/public/info`
- **Request a Founding 10 Join Token:** [GitHub Discussions](https://github.com/MarcoCerux/magma/discussions)

---

## 1. Hardware & Software Requirements

| Requirement | Detail |
| :--- | :--- |
| **NVIDIA GPU** | CUDA drivers + `nvidia-smi` (`Class S` ≥ 3 GB, `Class M` ≥ 8 GB e.g. RTX 3060/3070/4060, `Class L` ≥ 24 GB e.g. RTX 3090/4090/A100) |
| **Runtime** | **Node.js `>= 22`** (`@qvac/sdk@0.24.0` installed via `npm ci` inside `qvac-runtime/`) |
| **OS** | Linux Ubuntu/Debian (`x64` — Vast.ai, cloud GPU, bare metal) or Windows 10/11 (`x64`) |
| **Power & Thermals** | AC power recommended; built-in HITL thermal guard (`MAGMA_MAX_TEMP_C=78`, recommended `74` on laptops) |
| **Join Token** | Anti-Sybil `MAGMA_WORKER_JOIN_TOKEN` issued by your Trust Network Operator (`MagmaFoundry EU` or your own VPS) |

---

## 2. Option A — Linux / Vast.ai / Cloud GPU (Direct Public Port `7810`)

> Use this path on **Vast.ai** (expose `-p 7810:7810` in Docker Options), cloud GPU VMs, or any Linux server with an open TCP port.

```bash
# 1) Clone repo & install QVAC + WDK worker dependencies
git clone https://github.com/MarcoCerux/magma.git
cd magma/qvac-runtime && npm ci && cd ..

# 2) Generate a dedicated non-custodial BIP-39 worker seed (never printed or committed)
SEED=$(node -e "import('ethers').then(e=>console.log(e.Wallet.createRandom().mnemonic.phrase))")

# 3) Write local .env.worker (chmod 600, gitignored)
cat << EOF > .env.worker
MAGMA_TRUST_NODE_URL=https://eu.magmafoundry.org
MAGMA_WORKER_JOIN_TOKEN=<YOUR_JOIN_TOKEN>
MAGMA_WORKER_PUBLIC_ENDPOINT=http://<YOUR_PUBLIC_IP>:<MAPPED_PORT_7810>
MAGMA_WORKER_BIND=0.0.0.0
MAGMA_WORKER_PORT=7810
MAGMA_DEFAULT_MODEL=GEMMA4_4B_MULTIMODAL_Q4_K_M
MAGMA_MAX_TEMP_C=78
MAGMA_WDK_SEED_PHRASE="${SEED}"
EOF
chmod 600 .env.worker
unset SEED

# 4) Start GPU Worker daemon in background
set -a; source .env.worker; set +a
nohup node qvac-runtime/magma-qvac-worker.mjs > magma-worker.log 2>&1 &
sleep 4 && tail -n 20 magma-worker.log
```

Within **5 seconds**, your GPU will appear under `workers_online` at `https://eu.magmafoundry.org/public/info`!

> **Multi-Model Tip:** You can specialize your GPU by changing `MAGMA_DEFAULT_MODEL` to `HEALTHCARE_4B_MEDICAL_Q4_K_M` (`MedPsy`), `TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M` (`TranslatePsy`), or `QWEN3_600M_INST_Q4`. Magma's **Weighted Fair Routing (SWRR)** gives a **`1.5× Warm-VRAM` boost** to workers that already hold the requested model hot in VRAM.

---

## 3. Option B — Home PC / Laptop Behind Router (Windows 11 or Linux, Zero Port Forwarding)

> Have an **RTX 3060 / 3070 / 4070 / 4090** at home behind a NAT/Wi-Fi router? Until **KZ-025 (native outbound-only WebSocket/Holepunch worker reverse channel)** ships, you can join in 2 minutes with zero router changes using Cloudflare's free `cloudflared` quick tunnel:

### Windows PowerShell (Terminal 1 — Temporary Reverse Tunnel)
```powershell
winget install --id Cloudflare.cloudflared -e
cloudflared tunnel --url http://127.0.0.1:7810
```
Copy the `https://<random>.trycloudflare.com` URL printed by `cloudflared`.

### Windows PowerShell (Terminal 2 — Start Magma GPU Worker)
```powershell
git clone https://github.com/MarcoCerux/magma.git
cd magma\qvac-runtime; npm ci; cd ..

$env:MAGMA_TRUST_NODE_URL = "https://eu.magmafoundry.org"
$env:MAGMA_WORKER_JOIN_TOKEN = "<YOUR_JOIN_TOKEN>"
$env:MAGMA_WORKER_PUBLIC_ENDPOINT = "https://<YOUR_TRYCLOUDFLARE_URL>"
$env:MAGMA_WORKER_BIND = "127.0.0.1"
$env:MAGMA_WORKER_PORT = "7810"
$env:MAGMA_DEFAULT_MODEL = "GEMMA4_4B_MULTIMODAL_Q4_K_M"
$env:MAGMA_MAX_TEMP_C = "74"
$env:MAGMA_WDK_SEED_PHRASE = (node -e "import('ethers').then(e=>console.log(e.Wallet.createRandom().mnemonic.phrase))")

node qvac-runtime/magma-qvac-worker.mjs
```

> **Note on Home Testing (`Anti-Self-Farming`):** On the Free Tier (`0 USDt`), the Trust Node automatically avoids routing free requests back to a worker sharing the same household IP (preventing self-farming). External users on `https://magmafoundry.org` will immediately route to your home GPU, and you can verify your live registration at `https://eu.magmafoundry.org/public/info`.

---

## 4. Worker Configuration Reference (`.env.worker`)

| Variable | Default | Meaning |
| :--- | :---: | :--- |
| `MAGMA_TRUST_NODE_URL` | `https://eu.magmafoundry.org` | Target Trust Network HTTPS endpoint |
| `MAGMA_WORKER_JOIN_TOKEN` | *(required)* | Timing-safe `X-Magma-Worker-Token` issued by the Trust Operator |
| `MAGMA_WORKER_PUBLIC_ENDPOINT` | *(required)* | Reachable `http(s)://...` URL where the Trust Node dispatches `/infer/stream` |
| `MAGMA_DEFAULT_MODEL` | `GEMMA4_4B_MULTIMODAL_Q4_K_M` | Model pre-warmed in VRAM on startup |
| `MAGMA_MAX_TEMP_C` | `78` (`74` on laptops) | HITL thermal ceiling (°C); returns `HTTP 503` if exceeded |
| `MAGMA_HEARTBEAT_INTERVAL_MS` | `5000` | EIP-191 signed Hardware Passport heartbeat cadence |
| `MAGMA_WDK_SEED_PHRASE` | *(local only)* | Non-custodial BIP-39 mnemonic (`m/44'/60'/0'/0/3`); **never share or commit** |

> **Wallet Security:** Keep `.env.worker` strictly local (`chmod 600` on Linux; ignored by `.gitignore`). Only your public EVM address (`0x...`) is ever shared with the Trust Network Operator for on-chain `setWorkerApproval(networkId, workerAddr, true)`.

---

## 5. How 8 GB Consumer GPUs (`Class S/M`) Earn Real USDt

Under **Magma `v0.9.0-freemium-pool`**, new visitors can test `Class S/M` models (`Gemma 4 E4B`, `MedPsy`, `TranslatePsy`, `Qwen 3 0.6B`) at **`0 USDt`** with zero signup — while **8 GB GPU Workers still earn real USDt**:

- **Paid Pro Pass Jobs (`10 USDt = 200,000 CU`):** Workers receive **`80%`** of verified Compute Units directly into their zero-gas **Worker Vault** (`redeem`, `restake`, or `1-click autoStake`), plus **`40%`** of end-of-epoch expiry breakage.
- **Try-Free Jobs (`0 USDt` for users):** Workers are paid in real **USDt** from the Trust Network's on-chain **`freeTierPool`**, split **`70%` on verified Free CU** and **`30%` as a `Free -> Pro` Conversion Bonus** (protected by HMAC anti-self-farming routing).
- **Strict Anti-Model-Downgrade (`HTTP 503`):** Every worker verifies live `nvidia-smi` VRAM with **`+15%` headroom** and refuses to silently swap a smaller model.

---

## 6. Roadmap: Native Zero-Port Home Join (`KZ-025`)

Next up after the public launch (**`KZ-025`**): native **outbound-only WebSocket / Holepunch reverse streaming** from `magma-qvac-worker.mjs` to `eu.magmafoundry.org` so home RTX 3070/4090 hosts can join with a single command and **zero external tunnel binary or router port forwarding**.
