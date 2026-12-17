# Guida Cloud Pilot H24 — Hetzner Trust Node + Vast.ai GPU Worker (`magma.crypto`)

Questa guida operativa permette al Founder di mettere online **H24** la demo pubblica live di **Magma (`v0.9.0-freemium-pool` su Arbitrum Sepolia)** con il **Setup A (`~€45–55/mese`)**, collegando il widget **Try Magma Live** di `https://marcocerux.github.io/magma`, il gateway **OpenAI `/v1/*`** e il server **MCP `/mcp`**.

---

## 1. Architettura & Stima Costi

| Modalità | Infrastruttura | GPU & Modelli | Costo Stimato |
| :--- | :--- | :--- | :---: |
| **Setup A (Raccomandato)** | **Nodo 1:** Hetzner VPS `CX22` (2 vCPU, 4 GB RAM, 0 GPU) + Cloudflare Tunnel HTTPS<br>**Nodo 2:** Vast.ai `RTX 3060 12 GB` / `RTX 3070` / `T4 16 GB` | Class S / Class M (`Gemma 4 E4B`, `Qwen 3 8B`, `Qwen 3.5/3.8`, `QVAC Psy`) | **~€45–55 / mese** |
| **Alternativa Lampo (5 min)** | **Nodo unico:** Vast.ai `All-in-One` (`MAGMA_VAST_MODE=all-in-one`) | Class S / Class M nello stesso container | **~€35–45 / mese** |
| **Upgrade 1-Click Class L** | Sostituisci solo il Nodo 2 Vast.ai con `RTX 3090 24 GB` (`$0.14–$0.22/h`) | Anche Class L (`Gemma 4 27B / 31B Multimodal`) | **~€105–155 / mese** |

**Contratti live Arbitrum Sepolia (`421614`) già pronti nel template:**
- `MockUSDT`: `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78`
- `MagmaComputeEscrow (v0.9.0)`: `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D`

---

## 2. Nodo 1 — Hetzner VPS `CX22` (`€4.5/mese`, 0 GPU) + HTTPS in 5 minuti

### Step 2.1 — Crea il VPS e installa Docker
1. Su **Hetzner Cloud**, crea un server **CX22** (`Debian 12` o `Ubuntu 24.04`, location EU `Falkenstein` o `Helsinki`, SSH key abilitata).
2. Collegati via SSH e installa Docker + Git:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
sudo apt-get update && sudo apt-get install -y git openssl curl
```
*(Riapri la sessione SSH se richiesto per attivare il gruppo `docker`.)*

### Step 2.2 — Clona il repository e configura `.env`
```bash
git clone https://github.com/MarcoCerux/magma.git
cd magma
cp deploy/cloud-pilot/.env.cloud-pilot.example deploy/cloud-pilot/.env
chmod 600 deploy/cloud-pilot/.env
```

Genera i due token segreti casuali (32 byte hex) e annota `MAGMA_WORKER_JOIN_TOKEN` per il Nodo 2 Vast.ai:
```bash
echo "MAGMA_ADMIN_TOKEN=$(openssl rand -hex 32)"
echo "MAGMA_WORKER_JOIN_TOKEN=$(openssl rand -hex 32)"
```

Modifica `deploy/cloud-pilot/.env` (`nano deploy/cloud-pilot/.env`) impostando:
- `MAGMA_ADMIN_TOKEN` e `MAGMA_WORKER_JOIN_TOKEN` appena generati;
- `MAGMA_WDK_SEED_PHRASE` (la mnemonica BIP-39 del tuo wallet Arbitrum Sepolia testnet, mai mainnet!);
- `MAGMA_CORS_ORIGINS=https://marcocerux.github.io` (puoi aggiungere domini separati da virgola);
- `CLOUDFLARE_TUNNEL_TOKEN` (se usi il Named Tunnel gratuito Cloudflare) oppure `MAGMA_DOMAIN` (se usi Caddy).

### Step 2.3 — Avvia Trust Node + HTTPS automatico

**Opzione A (Consigliata — Cloudflare Named Tunnel gratuito, zero porte aperte sul firewall):**
1. Su [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks → Tunnels → Create a tunnel → Cloudflared**, copia il `Token` in `CLOUDFLARE_TUNNEL_TOKEN` dentro `deploy/cloud-pilot/.env` e aggiungi un **Public Hostname** (es. `demo.tuodominio.com`) puntato a `http://magma-trust-node:7710`.
2. Avvia lo stack:
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile tunnel up -d --build
```

**Opzione B (Test immediato 0 account — Cloudflare Quick Tunnel `*.trycloudflare.com`):**
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile quick-tunnel up -d --build
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml logs cloudflared-quick | grep trycloudflare
```

**Opzione C (Dominio custom con Caddy Let's Encrypt automatico — richiede porte `80`/`443` aperte):**
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile caddy up -d --build
```

Verifica locale su Hetzner:
```bash
curl -fsS http://127.0.0.1:7710/health
```

---

## 3. Nodo 2 — Vast.ai GPU Worker (`RTX 3060 12 GB` / `RTX 3070` / `T4 16 GB`)

### Step 3.1 — Imposta il Budget Cap & Filtra l'istanza su Vast.ai
> **REGOLA D'ORO FINANZIARIA:** prima di noleggiare qualsiasi GPU su [Vast.ai](https://cloud.vast.ai/), vai su **Billing → Spending Limit** e imposta un limite mensile rigido (es. **`$55`**) + auto-stop così non avrai mai sorprese in fattura!

Imposta questi filtri esatti in **Search**:
- **GPU:** `RTX 3060` (12 GB), `RTX 3070` (8 GB) oppure `Tesla T4` (16 GB)
- **Type:** **`On-Demand`** (evita *Interruptible* per una demo H24 stabile)
- **Reliability:** **`> 98%`**
- **Price:** **`$0.04 – $0.07 / hr`** (`~$30–$50/mese` H24)
- **Disk Space:** `30 GB` (per i pesi quantizzati QVAC GGUF)
- **Ports:** esponi la porta TCP **`7810`** (`-p 7810:7810`) nella configurazione del template Docker.

### Step 3.2 — Avvio del GPU Worker collegato al Trust Node Hetzner
Sull'istanza Vast.ai (via SSH o startup script del template CUDA 12.4):

```bash
git clone https://github.com/MarcoCerux/magma.git
cd magma
docker build -f deploy/cloud-pilot/Dockerfile.vast-worker -t magma-vast-worker:latest .

docker run -d --name magma-vast-worker --gpus all --restart unless-stopped \
  -p 7810:7810 \
  -v magma_qvac_cache:/var/cache/magma-qvac \
  -e MAGMA_VAST_MODE=worker \
  -e MAGMA_TRUST_NODE_URL="https://<TUO_URL_HTTPS_HETZNER>" \
  -e MAGMA_WORKER_JOIN_TOKEN="<STESSO_TOKEN_DI_HETZNER>" \
  -e MAGMA_WORKER_PUBLIC_URL="http://<IP_PUBBLICO_VAST>:<PORTA_MAPPATA_7810>" \
  -e MAGMA_WDK_SEED_PHRASE="<SEED_BIP39_WORKER_TESTNET>" \
  -e MAGMA_DEFAULT_MODEL="GEMMA4_4B_MULTIMODAL_Q4_K_M" \
  -e MAGMA_HITL_MAX_TEMP_C=78 \
  magma-vast-worker:latest

docker logs -f magma-vast-worker
```

Se preferisci avviare direttamente senza Docker-in-Docker (dentro un container Vast.ai già basato su CUDA 12.4 + Node 22):
```bash
cd magma/qvac-runtime && npm ci --omit=dev && cd ..
export MAGMA_VAST_MODE=worker
export MAGMA_TRUST_NODE_URL="https://<TUO_URL_HTTPS_HETZNER>"
export MAGMA_WORKER_JOIN_TOKEN="<STESSO_TOKEN_DI_HETZNER>"
export MAGMA_WORKER_PUBLIC_URL="http://<IP_PUBBLICO_VAST>:<PORTA_MAPPATA_7810>"
export MAGMA_WDK_SEED_PHRASE="<SEED_BIP39_WORKER_TESTNET>"
./deploy/cloud-pilot/start-vast-worker.sh
```

---

## 4. Alternativa Lampo (5 min): All-in-One su solo Vast.ai & Upgrade a `RTX 3090`

### Modalità All-in-One (`~€35–€45/mese`, 1 solo container)
Se vuoi partire subito senza Hetzner, avvia l'immagine Vast.ai con `MAGMA_VAST_MODE=all-in-one` esponendo la porta `7710`:

```bash
docker run -d --name magma-all-in-one --gpus all --restart unless-stopped \
  -p 7710:7710 \
  -v magma_qvac_cache:/var/cache/magma-qvac \
  --env-file deploy/cloud-pilot/.env \
  -e MAGMA_VAST_MODE=all-in-one \
  -e MAGMA_NO_LOCAL_GPU=false \
  magma-vast-worker:latest
```
Poi punta un Cloudflare Tunnel (`cloudflared tunnel --url http://127.0.0.1:7710`) per ottenere HTTPS istantaneo.

### Upgrade 1-Click a `RTX 3090 24 GB` (`Class L 27B/31B`)
Con il Setup A non devi toccare nulla sul Trust Node Hetzner:
1. Noleggia su Vast.ai una **`RTX 3090 24 GB`** (`Reliability > 98%`, `On-Demand`).
2. Avvia lo stesso identico comando `docker run` del Nodo 2 con `MAGMA_DEFAULT_MODEL="GEMMA4_27B_MULTIMODAL_Q4_K_M"` (o `GEMMA4_31B_MULTIMODAL_Q4_K_M`).
3. Il Worker invierà automaticamente il nuovo Passaporto Hardware (`Class L`, 24 GB VRAM) firmato EIP-191 al Trust Node Hetzner e sbloccherà i modelli Class L in < 10 secondi.

---

## 5. Collegamento a `site/index.html` & Smoke Test End-to-End

### 5.1 Collega il widget *Try Magma Live*
In `site/index.html`, imposta l'endpoint pubblico HTTPS del tuo Trust Node (es. `https://demo.magma.example` o il tuo URL Cloudflare Tunnel) nella configurazione del widget *Try Magma Live* (e verifica che `MAGMA_CORS_ORIGINS=https://marcocerux.github.io` sia attivo nel `.env` del Trust Node).

### 5.2 Smoke Test sui 4 endpoint pubblici
Sostituisci `MAGMA_URL` con il tuo URL HTTPS live ed esegui:

```bash
export MAGMA_URL="https://<TUO_URL_HTTPS_LIVE>"

# 1. Telemetria pubblica, profilo attivo, GPU worker online e stato Growth Pool
curl -fsS "${MAGMA_URL}/public/info" | jq .

# 2. Try Free Chat Streaming (NDJSON live token-by-token, zero wallet/gas)
curl -N -X POST "${MAGMA_URL}/free/chat/stream" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Spiega Magma in una frase.","model":"GEMMA4_4B_MULTIMODAL_Q4_K_M"}'

# 3. Gateway OpenAI-compatibile (/v1/models)
curl -fsS "${MAGMA_URL}/v1/models" | jq '.data[].id'

# 4. Server MCP Streamable HTTP (initialize + tools/list)
curl -fsS -X POST "${MAGMA_URL}/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | jq .

curl -fsS -X POST "${MAGMA_URL}/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' | jq '.result.tools[].name'
```

### Checklist Sicurezza Pre-Go-Live
- [ ] `deploy/cloud-pilot/.env` **NON** è tracciato in Git (`chmod 600`).
- [ ] `MAGMA_PUBLIC_DEMO_MODE=true` attivo sul Trust Node pubblico (blocca mutazioni admin senza `MAGMA_ADMIN_TOKEN`).
- [ ] `MAGMA_CORS_ORIGINS` limitato ai soli domini consentiti (`https://marcocerux.github.io`).
- [ ] Spending Limit mensile impostato su Vast.ai Billing.
- [ ] Wallet WDK di demo contiene **solo** fondi testnet Arbitrum Sepolia (zero fondi mainnet).
