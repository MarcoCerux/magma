# Guida Operatore VPS H24 — Magma Trust Node (`magma.crypto`)

Questa guida descrive come avviare e gestire un **Magma Trust Node** H24 su un VPS Linux minimale per operare come **Trusted Advisor** (Trust Network Operator) sulla rete **Magma**, senza richiedere alcuna GPU.

Il Trust Node esegue il routing *Model-Aware* con protezione **Anti-Downgrade**, riceve gli heartbeat hardware dei Compute Worker (`POST /heartbeat`), coordina apertura/chiusura dei cottimi Kaizen (`/session/open`, `/session/chat`, `/session/close`) ed espone telemetria e stato su `/health` e `/workers`.

---

## 1. Requisiti Minimi VPS

Il binario `magma-trust-node` è scritto in Rust puro (`std`, zero dipendenze CUDA/GPU) e consuma pochissima RAM.

| Risorsa | Requisito Minimo | Raccomandato (Produzione) |
| :--- | :--- | :--- |
| **CPU** | 1 vCPU (x86_64 o ARM64) | 2 vCPU |
| **RAM** | 512 MB (container limitato a `256m`) | 1 GB |
| **GPU** | **0 GPU** (nessuna scheda video richiesta) | 0 GPU |
| **Disco** | 5 GB liberi (build Docker + log) | 10 GB SSD |
| **OS** | Ubuntu 22.04/24.04 LTS o Debian 12 Bookworm | Debian 12 Bookworm |
| **Software** | Docker Engine 24+ e Docker Compose v2 (`docker compose`) | + Caddy o Nginx (TLS) |

Installazione rapida di Docker su Ubuntu/Debian:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
docker --version && docker compose version
```

---

## 2. Configurazione `.env` (Profilo Operatore)

Clona il repository sul VPS e crea il file `.env` partendo dal template `.env.example` (**non committare mai `.env`**):

```bash
cp .env.example .env
chmod 600 .env
```

Compila i parametri essenziali per il profilo Operatore in `.env`:

```dotenv
# Porta esposta sull'host (dietro reverse proxy TLS consigliato: 127.0.0.1:7700)
MAGMA_TRUST_NODE_PORT=7700

# Rete EVM e contratti Magma (esempio: Ethereum Sepolia live v0.2.0-beta)
MAGMA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
MAGMA_USDT_ADDR=0x73d0b93c58657c6013ccaa5b0dfc456ba3965945
MAGMA_ESCROW_ADDR=0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4

# Indirizzo pubblico dell'Operatore (Trusted Advisor)
MAGMA_OPERATOR_ADDR=0x<TUO_INDIRIZZO_OPERATORE>

# Opzionale: percorso di Foundry `cast` dentro il container (vedi nota RM-04 sotto)
MAGMA_CAST_BIN=/usr/local/bin/cast
# Imposta true per includere `cast` nell'immagine Docker in fase di build:
MAGMA_INSTALL_FOUNDRY_CAST=false
```

> **Nota `cast` & Evoluzione `RM-04`:** nella release `v0.2.x`, il settlement on-chain da `magma-trust-node` usa Foundry `cast` quando `MAGMA_USDT_ADDR` e `MAGMA_ESCROW_ADDR` sono valorizzati (se vuoti, il nodo gira in modalità routing/off-chain). Puoi abilitare `cast` impostando `MAGMA_INSTALL_FOUNDRY_CAST=true` in `.env` oppure montando in sola lettura il binario dell'host (`/usr/local/bin/cast:/usr/local/bin/cast:ro`) in `docker-compose.operator.yml`. In **`RM-04`** il ponte CLI `cast` sarà sostituito da un signer Rust EVM nativo compatibile WDK/Alloy con chiave Operatore isolata.

---

## 3. Avvio H24 e Verifica `/health`

Avvia il container in background con build multi-stage (`rust:1.85-slim-bookworm` → `debian:bookworm-slim`):

```bash
docker compose -f docker-compose.operator.yml up -d --build
```

Controlla stato, healthcheck e log del servizio:

```bash
docker compose -f docker-compose.operator.yml ps
docker compose -f docker-compose.operator.yml logs -f magma-trust-node
```

Verifica l'endpoint di salute HTTP `/health`:

```bash
curl -fsS http://127.0.0.1:7700/health
```

Risposta attesa (`200 OK`):

```json
{"status":"ok","network":"Magma Verified Alpha","tier":"Verified","stake_usdt":100000,"workers_online":0}
```

Per verificare la lista live dei Compute Worker connessi tramite heartbeat:

```bash
curl -fsS http://127.0.0.1:7700/workers
```

---

## 4. Onboarding On-Chain: Self-Bond `>= 15%`, Piani, Worker e Auto-Listing

Una volta attivo il Trust Node H24, l'Operatore configura il proprio Trust Network sul contratto `MagmaComputeEscrow` usando il proprio wallet Operatore (WDK / hardware wallet / `cast send` da macchina di gestione separata):

### 4.1 Deposito Self-Bond (`>= 15%` dello Stake Totale)

Il protocollo impone `MIN_SELF_BOND_RATIO_BPS = 1500` (**15%**): il Self-Bond dell'Operatore è la garanzia *First-Loss* (viene tagliato per primo in caso di frode o violazione SLA prima degli Staker delegati).

1. Approva `MagmaComputeEscrow` a spendere gli USDt (6 decimali) dal wallet Operatore:
   ```bash
   cast send "$MAGMA_USDT_ADDR" "approve(address,uint256)" "$MAGMA_ESCROW_ADDR" 15000000000 \
     --rpc-url "$MAGMA_RPC_URL" --private-key "$OPERATOR_MANAGEMENT_PK"
   ```
2. Deposita il Self-Bond sulla tua rete (`networkId`, es. `1`):
   ```bash
   cast send "$MAGMA_ESCROW_ADDR" "addSelfBond(uint256,uint256)" 1 15000000000 \
     --rpc-url "$MAGMA_RPC_URL" --private-key "$OPERATOR_MANAGEMENT_PK"
   ```

### 4.2 Creazione dei Piani di Abbonamento (`createSubscriptionPlan`)

L'Operatore definisce i piani commercializzati verso i Clienti tramite:
`createSubscriptionPlan(networkId, name, priceUsdt, billingPeriodSecs, includedComputeUnits, topUpPricePer1kCu, allowedWorkloadMask, minJobComputeUnits, priorityTier)`

Bitmask `allowedWorkloadMask`: `1` = Chat, `2` = CodingAgent, `4` = BatchInference, `8` = LoraTraining, `16` = Multimodal.

- **Piano `Starter 10 USDt`** (Chat + Coding = mask `3`, 30 giorni = `2592000`s, `10000` CU incluse, top-up `1.00 USDt / 1k CU`):
  ```bash
  cast send "$MAGMA_ESCROW_ADDR" \
    "createSubscriptionPlan(uint256,string,uint256,uint64,uint64,uint256,uint16,uint64,uint8)" \
    1 "Starter 10 USDt" 10000000 2592000 10000 1000000 3 1 1 \
    --rpc-url "$MAGMA_RPC_URL" --private-key "$OPERATOR_MANAGEMENT_PK"
  ```
- **Piano `Heavy Forge 250 USDt`** (Batch + LoRA + Multimodal = mask `28`, 30 giorni = `2592000`s, `300000` CU incluse, job minimo `100` CU):
  ```bash
  cast send "$MAGMA_ESCROW_ADDR" \
    "createSubscriptionPlan(uint256,string,uint256,uint64,uint64,uint256,uint16,uint64,uint8)" \
    1 "Heavy Forge 250 USDt" 250000000 2592000 300000 800000 28 100 2 \
    --rpc-url "$MAGMA_RPC_URL" --private-key "$OPERATOR_MANAGEMENT_PK"
  ```

### 4.3 Approvazione dei Compute Worker (`setWorkerApproval`)

Sui Trust Network di tier `Verified` o `Privacy`, solo i Worker esplicitamente verificati e approvati dall'Operatore possono accettare cottimi (`claimTask`):

```bash
cast send "$MAGMA_ESCROW_ADDR" "setWorkerApproval(uint256,address,bool)" \
  1 0x<INDIRIZZO_WALLET_WORKER> true \
  --rpc-url "$MAGMA_RPC_URL" --private-key "$OPERATOR_MANAGEMENT_PK"
```

### 4.4 Auto-Listing nella Directory Magma App

Non appena:
1. il Trust Network è `active` on-chain con Self-Bond `>= 15%` e almeno un `SubscriptionPlan` attivo,
2. l'endpoint pubblico HTTPS del tuo Trust Node risponde `200 OK` su `/health`,
3. almeno un Worker approvato invia heartbeat regolari (`POST /heartbeat`, TTL `180s`),

il tuo Trust Network risulta automaticamente idoneo per l'**Auto-Listing** nella Directory di **Magma App** (con visibilità su Tier, Stake Totale, Self-Bond ratio, capacità GPU live e piani disponibili).

---

## 5. Note di Sicurezza VPS

1. **Reverse Proxy TLS obbligatorio (Caddy o Nginx):**
   - Non esporre la porta `7700` in chiaro su Internet. In `docker-compose.operator.yml` limita il bind all'interfaccia locale (`127.0.0.1:7700:7700` se il proxy è sullo stesso VPS) e termina TLS 1.3 con certificati Let's Encrypt automatici.
   - Esempio minimale `Caddyfile`:
     ```caddy
     tn.tuodominio.example {
         reverse_proxy 127.0.0.1:7700
     }
     ```
2. **Isolamento della Chiave Operatore:**
   - Usa un indirizzo dedicato esclusivamente al ruolo Operatore (mai riutilizzare la chiave Treasury, Staker o Worker).
   - Mantieni le chiavi di governance/Self-Bond ad alto valore su cold/hardware wallet separato; sul VPS H24 conserva solo i segreti strettamente necessari in `.env` con permessi `chmod 600 .env` (escluso da Git e dal build context Docker).
3. **Hardening Container (Zero Root):**
   - Il container gira come utente di sistema non privilegiato `magma` (UID `10001`), con filesystem root in sola lettura (`read_only: true`), `tmpfs` `noexec,nosuid` su `/tmp`, `security_opt: ["no-new-privileges:true"]`, `cap_drop: ["ALL"]` e limiti rigorosi CPU/RAM (`1.0` vCPU, `256m`).
4. **Firewall di Rete (UFW):**
   - Apri verso l'esterno solo `22/tcp` (SSH con chiave), `80/tcp` e `443/tcp` (reverse proxy TLS):
     ```bash
     sudo ufw default deny incoming
     sudo ufw allow 22/tcp
     sudo ufw allow 80/tcp
     sudo ufw allow 443/tcp
     sudo ufw enable
     ```

---

## 6. Operator Plan Studio (`/operator`), Free-Tier Growth Pool (`v0.9.0`) & Cloud Pilot

A partire da **`v0.7.1` / `v0.9.0-freemium-pool`**, l'Operatore dispone di strumenti avanzati direttamente da console web e on-chain:

> **Novità Operative `v0.9.0`:**
> - **Operator Plan Studio (`/operator`):** crea e gestisci i piani commerciali con calibrazione di mercato (**`Starter 10 USDt = 200.000 CU`**, ovvero `50 µUSDt/CU`) e pubblicazione immediata verso il selettore dinamico dei Clienti.
> - **Free-Tier Growth Pool (`configureFreeTier`):** attiva la prova gratuita `Class S/M` per l'acquisizione utenti destinando una quota parametrica al Growth Pool on-chain (**`0–10%`** del volume attivo Pro e **`0–25%`** del breakage mensile), distribuito automaticamente ai Worker partecipanti con split **`70%` CU Free verificate / `30%` Bonus Conversione `Free → Pro`**.
> - **Contratti Live Arbitrum Sepolia (`421614`, `v0.9.0`):**
>   - `MagmaComputeEscrow`: `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D`
>   - `MockUSDT`: `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78`

Per il deploy chiavi-in-mano del **Setup A Cloud Pilot** (**Hetzner VPS `CX22` + Cloudflare Tunnel HTTPS + Worker GPU su Vast.ai**), segui la guida completa: [docs/CLOUD-PILOT-SETUP-GUIDE.md](CLOUD-PILOT-SETUP-GUIDE.md).
