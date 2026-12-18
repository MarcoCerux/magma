# Guida Cloud Pilot H24 — Google Cloud (GCP) Trust Node + Vast.ai GPU Worker

Questa guida operativa permette di mettere online **H24 / 7 giorni su 7** la demo pubblica live di **MAGMA (`v0.9.2-cloud-pilot` su Arbitrum Sepolia)** combinando:
- **Nodo 1 — Google Cloud (GCP Compute Engine, `0 GPU`)** come **Magma Trust Node H24** stabile con HTTPS automatico (Cloudflare Tunnel gratuito o Caddy);
- **Nodo 2 — Vast.ai GPU Worker (`RTX 3060 12 GB` / `T4 16 GB` / `RTX 3070`)** collegato via **EIP-191 Signed Heartbeats**, pronto a servire il widget **Try Magma Live** su `https://magmafoundry.org`, il gateway **OpenAI `/v1/*`** e il server **MCP `/mcp`**.

---

## 1. Architettura & Budget Mensile H24/7 (`730 ore/mese`)

| Modalità | Infrastruttura (`H24 / 7d`) | GPU & Modelli | Costo Stimato / Mese |
| :--- | :--- | :--- | :---: |
| **Opzione 1 — Ultra-Smart (Consigliata)** | **Nodo 1:** GCP `e2-micro` *Always Free* (`us-central1`, 1 GB RAM + 2 GB swap, disco `pd-standard` 30 GB) + Cloudflare Tunnel HTTPS<br>**Nodo 2:** Vast.ai `RTX 3060 12 GB` o `T4 16 GB` (`$0.04–$0.055/h` + 30 GB NVMe) | Class S / Class M (`Gemma 4 E4B`, `MedPsy 4B`, `TranslatePsy 4B`, `Qwen 3 8B`) | **~€31 – €46 / mese** |
| **Opzione 2 — Comfort EU (`e2-small`)** | **Nodo 1:** GCP `e2-small` Europa (**`europe-west4`** Olanda / hub Amsterdam, 2 GB RAM, `pd-standard` 20 GB)<br>**Nodo 2:** Vast.ai `RTX 3060 12 GB` o `T4 16 GB` | Class S / Class M con latenza ottimale verso il cuore d'Europa e gli host GPU europei (`€0` di GCP se hai crediti Free Trial!) | **~€48 – €61 / mese** |
| **Alternativa Lampo (5 min)** | **Nodo unico:** solo Vast.ai `All-in-One` (`MAGMA_VAST_MODE=all-in-one`) + Cloudflare Tunnel | Class S / Class M nello stesso container | **~€32 – €42 / mese** |
| **Upgrade 1-Click Class L** | Sostituisci solo il Nodo 2 Vast.ai con `RTX 3090 24 GB` (`$0.13–$0.15/h`, On-Demand) | Anche **Class L (`Gemma 4 31B`, `Qwen 3.8 27B`)** live senza cold start | **~€112 – €128 / mese** |

*(Nota: tutti i file Docker funzionano identici al 100% anche su un VPS europeo economico come **Hetzner `CX22`** a `~€4.5/mese` se in futuro vuoi ridurre ulteriormente il costo del Trust Node.)*

**Contratti live Arbitrum Sepolia (`421614`, `v0.9.0-freemium-pool`) già pronti nel template:**
- `MockUSDT`: `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78`
- `MagmaComputeEscrow (v0.9.0)`: `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D`

---

## 2. Nodo 1 — Google Cloud (GCP) Trust Node H24 (`0 GPU`)

### Step 2.1 — Imposta il Budget Alert su GCP (Anti-Sorpresa!)
Prima di creare la VM, apri [Google Cloud Console → Billing → Budgets & alerts](https://console.cloud.google.com/billing/budgets) e imposta un alert mensile a **`€20 / mese`** (soglie `50%`, `90%`, `100%`).

### Step 2.2 — Crea la VM GCP (Console Web o `gcloud` CLI)

> **Regola anti-sorpresa GCP:** seleziona **sempre** disco **`Standard persistent disk` (`pd-standard`)** — mai `pd-balanced` o `pd-ssd`! Se usi **Opzione 1 (`e2-micro` Always Free)**, la zona **deve** essere USA (`us-central1-a`, `us-west1-b` o `us-east1-b`). Se usi **Opzione 2 (`e2-small`)**, scegli **`europe-west4-a` (Olanda / hub Amsterdam)** — centrale in Europa con ottima latenza sia verso gli utenti europei sia verso gli host GPU Vast.ai EU.

**Via `gcloud` CLI (1 comando — Opzione 2 `e2-small` Olanda `europe-west4-a`, oppure sostituisci con `e2-micro` + `--zone=us-central1-a` per Always Free):**
```bash
gcloud compute instances create magma-trust-node \
  --zone=europe-west4-a \
  --machine-type=e2-small \
  --image-family=debian-12 \
  --image-project=debian-cloud \
  --boot-disk-type=pd-standard \
  --boot-disk-size=20GB
```

*(Con Cloudflare Tunnel **NON** devi aprire nessuna porta inbound sul firewall GCP! Se invece scegli Caddy con dominio tuo, aggiungi `--tags=http-server,https-server`.)*

Collegati via SSH dal browser (*Compute Engine → VM instances → SSH*) oppure da terminale:
```bash
gcloud compute ssh magma-trust-node --zone=europe-west4-a
```

### Step 2.3 — (Solo se hai scelto `e2-micro` 1 GB RAM) Aggiungi 2 GB di Swap
Per compilare il container Docker senza esaurire la RAM su `e2-micro`:
```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### Step 2.4 — Installa Docker, clona il repo e configura `.env`
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
sudo apt-get update && sudo apt-get install -y git openssl curl jq
newgrp docker
```

Clona il repository e crea `.env` partendo dal template:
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
- `MAGMA_WDK_SEED_PHRASE` (la mnemonica BIP-39 del tuo wallet **Arbitrum Sepolia testnet**, mai mainnet!);
- `MAGMA_CORS_ORIGINS=https://magmafoundry.org,https://www.magmafoundry.org,https://marcocerux.github.io` (puoi aggiungere domini separati da virgola);
- `CLOUDFLARE_TUNNEL_TOKEN` (per Named Tunnel gratuito) oppure `MAGMA_DOMAIN` (se usi Caddy).

### Step 2.5 — Avvia il Trust Node H24 + HTTPS automatico

**Opzione A (Consigliata — Cloudflare Named Tunnel gratuito, 0 porte aperte sul firewall GCP):**
1. Su [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks → Tunnels → Create a tunnel → Cloudflared**, copia il `Token` in `CLOUDFLARE_TUNNEL_TOKEN` dentro `deploy/cloud-pilot/.env` e aggiungi un **Public Hostname** (es. `live.tuodominio.com`) puntato a `http://magma-trust-node:7710`.
2. Avvia lo stack:
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile tunnel up -d --build
```

**Opzione B (Test immediato in 30s, zero account — Cloudflare Quick Tunnel `*.trycloudflare.com`):**
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile quick-tunnel up -d --build
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml logs cloudflared-quick | grep trycloudflare
```

**Opzione C (Dominio custom con Caddy Let's Encrypt — richiede porte TCP `80`/`443` aperte su GCP Firewall):**
```bash
docker compose -f deploy/cloud-pilot/docker-compose.trust-node.yml --profile caddy up -d --build
```

Verifica locale sulla VM GCP:
```bash
curl -fsS http://127.0.0.1:7710/health
```

---

## 3. Nodo 2 — Vast.ai GPU Worker (`RTX 3060 12 GB` / `T4 16 GB` / `RTX 3070`)

### Step 3.1 — Budget Cap & Filtri Esatti su Vast.ai
> **REGOLA D'ORO FINANZIARIA:** su [Vast.ai](https://cloud.vast.ai/) carica **credito prepagato (`$40–$50`) senza auto-ricarica** (o imposta **Billing → Spending Limit** a `$50`) — così è matematicamente impossibile spendere un centesimo in più del budget!

Imposta questi filtri esatti in **Search**:
- **GPU:** `RTX 3060` (12 GB), `Tesla T4` (16 GB) oppure `RTX 3070` (8 GB)
- **Type:** **`On-Demand`** (evita *Interruptible* per una demo H24 stabile)
- **Reliability:** **`>= 98%`**
- **Price:** **`$0.035 – $0.06 / hr`** (`~$26–$44/mese` H24)
- **Storage cost:** `<= $0.15 / GB / mo` · **Disk Space:** `30 GB` (per modelli quantizzati QVAC)
- **Inet Down:** `>= 200 Mbps`
- **Ports:** esponi la porta TCP **`7810`** (`-p 7810:7810`) nella configurazione del template Docker.

### Step 3.2 — Avvio del GPU Worker collegato al Trust Node GCP
Sull'istanza Vast.ai (via SSH sul container CUDA 12.4):

```bash
git clone https://github.com/MarcoCerux/magma.git
cd magma
docker build -f deploy/cloud-pilot/Dockerfile.vast-worker -t magma-vast-worker:latest .

docker run -d --name magma-vast-worker --gpus all --restart unless-stopped \
  -p 7810:7810 \
  -v magma_qvac_cache:/var/cache/magma-qvac \
  -e MAGMA_VAST_MODE=worker \
  -e MAGMA_TRUST_NODE_URL="https://<TUO_URL_HTTPS_GCP>" \
  -e MAGMA_WORKER_JOIN_TOKEN="<STESSO_TOKEN_DI_GCP>" \
  -e MAGMA_WORKER_PUBLIC_ENDPOINT="http://<IP_PUBBLICO_VAST>:<PORTA_MAPPATA_7810>" \
  -e MAGMA_WDK_SEED_PHRASE="<SEED_BIP39_WORKER_TESTNET>" \
  -e MAGMA_DEFAULT_MODEL="GEMMA4_4B_MULTIMODAL_Q4_K_M" \
  -e MAGMA_MAX_TEMP_C=78 \
  magma-vast-worker:latest

docker logs -f magma-vast-worker
```

Se sei già dentro un container Vast.ai con CUDA 12.4 + Node 22 (senza Docker-in-Docker):
```bash
git clone https://github.com/MarcoCerux/magma.git
cd magma/qvac-runtime && npm ci --omit=dev && cd ..
export MAGMA_VAST_MODE=worker
export MAGMA_TRUST_NODE_URL="https://<TUO_URL_HTTPS_GCP>"
export MAGMA_WORKER_JOIN_TOKEN="<STESSO_TOKEN_DI_GCP>"
export MAGMA_WORKER_PUBLIC_ENDPOINT="http://<IP_PUBBLICO_VAST>:<PORTA_MAPPATA_7810>"
export MAGMA_WDK_SEED_PHRASE="<SEED_BIP39_WORKER_TESTNET>"
./deploy/cloud-pilot/start-vast-worker.sh
```

---

## 4. Alternativa Lampo (5 min): All-in-One su solo Vast.ai & Upgrade `RTX 3090`

### Modalità All-in-One (`~€32–€42/mese`, 1 solo container senza GCP)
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
Sul Trust Node **GCP** non tocchi **nulla**:
1. Noleggia su Vast.ai una **`RTX 3090 24 GB`** (`Reliability >= 98%`, `On-Demand`, `~$0.13–$0.15/h`).
2. Avvia lo stesso comando del Nodo 2 con `MAGMA_DEFAULT_MODEL="GEMMA4_31B_MULTIMODAL_Q4_K_M"` (o `QWEN3_8_27B_INST_Q4_K_M`).
3. Il Worker invierà automaticamente il Passaporto Hardware `Class L` (24 GB VRAM) firmato EIP-191 al Trust Node GCP senza downtime né cambio URL!

---

## 5. Collegamento a `site/index.html` & Smoke Test End-to-End

### 5.1 Collega il widget *Try Magma Live*
1. Puoi testare subito il tuo nodo senza modificare il codice aprendo:
   `https://magmafoundry.org/?node=https://<TUO_URL_HTTPS_GCP>`
2. Quando sei pronto a renderlo il nodo predefinito per tutti i visitatori, imposta `DEFAULT_LIVE_NODE_URL` in `site/index.html` con il tuo URL HTTPS e fai push su `main`.

### 5.2 Smoke Test sui 4 endpoint pubblici
```bash
export MAGMA_URL="https://<TUO_URL_HTTPS_GCP>"

# 1. Telemetria pubblica, GPU worker online e quota Free Tier
curl -fsS "${MAGMA_URL}/public/info" | jq .

# 2. Try Free Chat Streaming (NDJSON live, 0 USDt)
curl -N -X POST "${MAGMA_URL}/free/chat/stream" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Explain Magma in one sentence.","model":"GEMMA4_4B_MULTIMODAL_Q4_K_M"}'

# 3. Gateway OpenAI-compatibile (/v1/models)
curl -fsS "${MAGMA_URL}/v1/models" | jq '.data[].id'

# 4. Server MCP Streamable HTTP (initialize + tools/list)
curl -fsS -X POST "${MAGMA_URL}/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | jq .
```

### Checklist Sicurezza Pre-Go-Live
- [ ] Billing Budget Alert (`€20/m`) attivo su Google Cloud + disco `pd-standard`.
- [ ] Credito prepagato senza auto-ricarica / Spending Limit (`$50/m`) attivo su Vast.ai.
- [ ] `deploy/cloud-pilot/.env` **NON** tracciato in Git (`chmod 600`).
- [ ] `MAGMA_PUBLIC_DEMO_MODE=true` attivo sul Trust Node GCP (blocca tutte le 16 rotte mutanti senza `MAGMA_ADMIN_TOKEN`).
- [ ] `MAGMA_CORS_ORIGINS=https://magmafoundry.org,https://www.magmafoundry.org,https://marcocerux.github.io` configurato.
- [ ] Wallet WDK di demo contiene **solo** fondi testnet Arbitrum Sepolia (zero fondi mainnet).
