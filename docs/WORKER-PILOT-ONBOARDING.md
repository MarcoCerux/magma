# GPU Worker Onboarding Guide (`1-Click NAT-Zero`) — MagmaFoundry (`v0.9.3`)

Connect your **Gaming PC (RTX 3060 / 3070 / 4070 / 4090)** or **Cloud / Vast.ai GPU** to the live **MagmaFoundry EU Trust Network (`https://eu.magmafoundry.org`)** in under **60 seconds** — with **zero router port forwarding**, **zero external tunnel tools**, **Auto-Pause Gaming (0 FPS loss)**, and **per-worker EIP-191 security**.

- **Live Network & 1-Command Generator:** `https://magmafoundry.org/#join-worker`
- **EU Trust Node Telemetry:** `https://eu.magmafoundry.org/public/info`
- **Request a One-Time Founding 10 Invite Code:** [GitHub Discussions](https://github.com/MarcoCerux/magma/discussions)

---

## 1. Option A — Windows 11 Gaming / Home PC (1-Click Zero Prerequisites)

> **Zero Git, zero Node.js, zero `cloudflared`, zero router settings!**
> Everything installs cleanly inside `%LOCALAPPDATA%\MagmaWorker`, creates a **"Magma GPU Worker"** Desktop shortcut, and opens your **Local Gamer Dashboard (`http://127.0.0.1:7810`)**.

Open **PowerShell** and paste:
```powershell
irm https://magmafoundry.org/install.ps1 | iex
```

1. Your browser automatically opens **`http://127.0.0.1:7810`** (Local Gamer Dashboard).
2. Paste your **One-Time Invite Code** (`magma_inv_...`) and click **`Save & Connect`**.
3. The invite code is redeemed **once** and permanently bound to your locally generated **Tether WDK BIP-39** wallet (`0x...`) — zero shared secrets!
4. Built-in **Gamer-Safe Guardrails**:
   - **Auto-Pause Gaming (`0 FPS loss`):** detects external GPU utilization (`>= 35%` while idle) when you launch a game and pauses Magma automatically, resuming 30s after you finish playing.
   - **HITL Thermal Cap:** slider (`62°C–82°C`, default `74°C` on home rigs).
   - **AC Wake-Lock:** prevents Windows standby only while plugged into AC power and actively serving.

---

## 2. Option B — Linux / WSL2 Home PC (1-Click NAT-Zero `reverse-ws`)

```bash
curl -sSL https://magmafoundry.org/install.sh | bash
```
Then open **`http://127.0.0.1:7810`**, paste your one-time invite code (`magma_inv_...`), and click **`Save & Connect`**.

---

## 3. Option C — Vast.ai / Cloud GPU Server (Direct Port `7810`)

> For `Verified` datacenter GPUs (e.g. Vast.ai with `-p 7810:7810` in Docker Options):

```bash
# 1) Install Node 22 + clone Magma + install runtime
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs
git clone https://github.com/MarcoCerux/magma.git && cd magma/qvac-runtime && npm ci && cd ..

# 2) Generate local non-custodial BIP-39 seed & write .env.worker (chmod 600)
SEED=$(node -e "import('ethers').then(e=>console.log(e.Wallet.createRandom().mnemonic.phrase))")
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
chmod 600 .env.worker && unset SEED

# 3) Launch GPU Worker
set -a; source .env.worker; set +a
nohup node qvac-runtime/magma-qvac-worker.mjs > magma-worker.log 2>&1 &
sleep 5 && tail -n 15 magma-worker.log
```

---

## 3b. Option D — Enterprise H100 / B300 Datacenters (Tether **QVAC Grid** Backend, `12x–30x CU`)

> Already running Tether AI Research's pure C++ **QVAC Grid** inference engine (up to `2.6×` faster than vLLM) on enterprise **NVIDIA H100 / B300** GPUs? Plug idle datacenter capacity directly into Magma's **100% USDt settlement & Anti-Model-Downgrade layer** with zero open inbound ports (`reverse-ws`)!

```bash
git clone https://github.com/MarcoCerux/magma.git && cd magma/qvac-runtime && npm ci && cd ..
cat << EOF > .env.worker
MAGMA_TRUST_NODE_URL=https://eu.magmafoundry.org
MAGMA_WORKER_TRANSPORT=reverse-ws
MAGMA_INFERENCE_BACKEND=qvac-grid
MAGMA_QVAC_GRID_URL=http://127.0.0.1:8000
MAGMA_DEFAULT_MODEL=GEMMA4_31B_MULTIMODAL_Q4_K_M
MAGMA_MAX_TEMP_C=78
EOF
chmod 600 .env.worker && set -a && source .env.worker && set +a
nohup node qvac-runtime/magma-qvac-worker.mjs > magma-worker.log 2>&1 &
sleep 4 && tail -n 20 magma-worker.log
```

*(Optional: set `MAGMA_QVAC_GRID_API_KEY` if your QVAC Grid server requires Bearer auth, and `MAGMA_QVAC_GRID_MODEL_MAP='{"GEMMA4_31B_MULTIMODAL_Q4_K_M":"local-name"}'` to remap custom model IDs.)*

---

## 4. Operator Guide: Issuing One-Time Invite Codes & Single-Worker Revocation

Trust Network Operators (`Authorization: Bearer <MAGMA_ADMIN_TOKEN>`) never need to share a master password with external GPU hosts:

```bash
# Issue a single-use 15-minute Invite Code for a new GPU host
curl -sS -X POST https://eu.magmafoundry.org/operator/invites \
  -H "Authorization: Bearer ${MAGMA_ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"label":"Gamer-RTX4070-Italy","ttl_secs":900}'

# List invites & bound EIP-191 worker identities (no plaintext codes exposed)
curl -sS https://eu.magmafoundry.org/operator/invites \
  -H "Authorization: Bearer ${MAGMA_ADMIN_TOKEN}"

# Individually revoke a single misbehaving worker (immediately drops its reverse-ws socket)
curl -sS -X POST https://eu.magmafoundry.org/operator/workers/revoke \
  -H "Authorization: Bearer ${MAGMA_ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"worker":"0x..."}'
```

---

## 5. How 8 GB Consumer & Gaming GPUs (`Class S/M`) Earn Real USDt

- **Paid Pro Pass Jobs (`10 USDt = 200,000 CU`):** Workers earn **`80%`** of verified Compute Units directly in their zero-gas **Worker Vault** (`redeem`, `restake`, `1-click autoStake`) + **`40%`** of expiry breakage.
- **Try-Free Jobs (`0 USDt` for users):** Workers are paid in real **USDt** from the on-chain **`freeTierPool`** (`70%` Free CU + `30%` `Free -> Pro` Conversion Bonus), protected by HMAC anti-self-farming routing.
- **Anti-Model-Downgrade (`HTTP 503`):** Live `nvidia-smi` VRAM verification (`+15%` margin) enforces zero silent model substitution.

---

## 6. Next Milestone (`KZ-026`)

Once external grant/audit funding lands, we will bundle the exact same Local Gamer Dashboard & `reverse-ws` worker into an **EV Authenticode-signed `MagmaWorkerSetup.exe`** Windows System Tray app (zero SmartScreen prompts).
