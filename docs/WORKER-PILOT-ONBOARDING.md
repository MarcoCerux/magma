# Guida Pilot Worker Onboarding (`< 3 min`) — Magma (`magma.crypto`)

Questa guida accompagna i primi **5–10 Compute Worker pilota** (`v0.4.0-pilot`) dalla verifica del pacchetto firmato fino all'avvio del nodo GPU in meno di **3 minuti**, mantenendo controllo locale completo (*Human-in-the-Loop*) e custodia esclusiva delle chiavi tramite **Tether WDK BIP-39**.

---

## 1. Prerequisiti Rapidi

| Requisito | Dettaglio |
| :--- | :--- |
| **GPU NVIDIA** | Driver aggiornati con `nvidia-smi` disponibile (`Class S` ≥ 3 GB, `Class M` ≥ 6 GB, `Class L` ≥ 20 GB VRAM) |
| **Alimentazione** | Alimentazione AC collegata (`MAGMA_HITL_REQUIRE_AC=true` di default) |
| **OS** | Windows 10/11 (`x64`) o Linux Ubuntu/Debian (`x64`) |
| **Rete** | Accesso HTTPS/HTTP in uscita verso il Trust Node del proprio Operatore |

---

## 2. Verifica Integrità (`SHA256SUMS`) & Manifest Firmato

Prima di eseguire qualsiasi binario scaricato dalla GitHub Release `v0.4.0-pilot`, verifica sempre il digest SHA-256 rispetto al file `SHA256SUMS` e al `release-manifest.json`.

### Windows (PowerShell)
```powershell
Get-FileHash .\magma-v0.4.0-pilot-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS
Get-Content .\release-manifest.json
```
Confronta l'hash restituito da `Get-FileHash` (case-insensitive) con la riga corrispondente in `SHA256SUMS` e con il campo `"sha256"` in `release-manifest.json`.

### Linux (Bash)
```bash
sha256sum -c --ignore-missing SHA256SUMS
cat release-manifest.json
```
Se la release è stata firmata in CI tramite `RELEASE_SIGNER_SEED` (o localmente tramite `MAGMA_RELEASE_SIGNER_SEED`), il campo `"signature"` in `release-manifest.json` contiene la firma EIP-191 del payload canonico:
`magma-release:v1|<version>|<channel>|<platform>|<artifact_name>|<sha256>|<url>`
associata al campo `"signer"`.

---

## 3. Setup Guidato in `< 3 min`

### Windows
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\onboard-worker.ps1
```
Per automazione / CI / QA senza prompt interattivi:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\onboard-worker.ps1 `
  -NonInteractive -TrustNodeUrl "http://127.0.0.1:7700" -MaxTempC 74 -AutoAcceptMin 30
```

### Linux
```bash
chmod +x ./scripts/onboard-worker.sh
./scripts/onboard-worker.sh
```
Modalità non interattiva:
```bash
./scripts/onboard-worker.sh --non-interactive --trust-node-url "http://127.0.0.1:7700" --max-temp 74 --auto-accept-min 30
```

### Cosa esegue lo script (4 step automatici)
1. **Auto-Discovery Hardware:** interroga `nvidia-smi` (modello GPU, VRAM libera/totale, temperatura live) e stato alimentazione AC, assegnando automaticamente la classe (`Class S` / `Class M` / `Class L`) e controllando la soglia termica.
2. **Wallet Tether WDK BIP-39 Non-Custodial:** invoca `qvac-runtime/wdk-keygen.mjs` per generare una seed BIP-39 a 12 parole dentro `.env.worker` (già gitignored da `.env.*` e salvato con permessi `0600` su Linux). Se `.env.worker` contiene già una seed, **non viene mai sovrascritta né stampata su schermo**; viene mostrato solo l'indirizzo pubblico del Worker (`#3`).
3. **Salvataggio Policy HITL:** scrive in `.env.worker` i limiti di sicurezza dell'utente (vedi sezione 4).
4. **Pre-Flight Check:** verifica la raggiungibilità degli endpoint `/health` e `/p2p/peers` del Trust Node target e stampa il comando pronto per avviare `magma-worker`.

---

## 4. Configurazione Policy HITL (`.env.worker`)

Puoi modificare i limiti del tuo Worker in qualsiasi momento in `.env.worker`:

| Variabile | Default | Significato |
| :--- | :---: | :--- |
| `MAGMA_HITL_MAX_TEMP_C` | `74` | Temperatura GPU massima (°C) oltre la quale il Worker rifiuta nuovi cottimi |
| `MAGMA_HITL_AUTO_ACCEPT_MIN` | `30` | Durata massima (minuti) accettata in automatico; job più lunghi richiedono conferma umana |
| `MAGMA_HITL_REQUIRE_AC` | `true` | Accetta job solo se il PC/laptop è collegato alla rete elettrica (AC) |
| `MAGMA_TRUST_NODE_URL` | `http://127.0.0.1:7700` | Endpoint HTTP/HTTPS del Trust Node di riferimento |
| `MAGMA_UPDATE_CHANNEL` | `pilot` | Canale di aggiornamento (`pilot`, `beta`, `stable`) |

> **Sicurezza Wallet:** fai un backup offline della `MAGMA_WDK_SEED_PHRASE` presente in `.env.worker`. Non condividere mai `.env.worker` nei ticket di supporto né in repository Git. Comunica al tuo Trust Network Operator **solo** l'indirizzo pubblico `MAGMA_WORKER_ADDR` per ottenere `setWorkerApproval(networkId, workerAddr, true)`.

---

## 5. Code Signing Authenticode EV/OV per Release Windows

Per distribuire `magma-worker.exe` e `magma-trust-node.exe` a Worker pilota Windows senza falsi positivi di antivirus/SmartScreen (es. Norton, Windows Defender), la pipeline supporta **Windows Authenticode Code Signing (SHA-256 + RFC 3161 Timestamping)** senza mai committare certificati nel repository.

### In GitHub Actions (`.github/workflows/release.yml`)
Configura i seguenti **Repository / Environment Secrets** su GitHub:
- `WINDOWS_CERT_PFX_B64`: certificato `.pfx` (EV o OV) codificato in Base64.
- `WINDOWS_CERT_PASSWORD`: password di sblocco del file `.pfx`.
- `WINDOWS_TIMESTAMP_URL` *(opzionale)*: server timestamp RFC 3161 (default `http://timestamp.digicert.com`).
- `RELEASE_SIGNER_SEED` *(opzionale)*: seed BIP-39 dedicata esclusivamente alla firma EIP-191 di `release-manifest.json`.

### Packaging Locale (`scripts/package-release.ps1`)
Per firmare una build locale Windows senza salvare segreti su disco nel repo:
```powershell
$env:MAGMA_CODESIGN_PFX      = "C:\secure\magma-ev.pfx"
$env:MAGMA_CODESIGN_PASS     = "<password-certificato>"
$env:MAGMA_TIMESTAMP_URL     = "http://timestamp.digicert.com"
.\scripts\package-release.ps1 -Version "v0.4.0-pilot" -Channel "pilot" -Platform "windows-x64"
```
Per testare localmente generazione di `SHA256SUMS` e `release-manifest.json` senza produrre `.exe` non firmati:
```powershell
.\scripts\package-release.ps1 -Version "v0.4.0-pilot" -Channel "pilot" -ManifestOnly -OutputDir "dist-qa"
```

---

## 6. Come guadagnano anche i laptop da 8 GB (`Class S/M`) — Freemium Growth Pool & Cloud Pilot

Con il modello **Freemium Unified (`v0.9.0-freemium-pool`)**, i nuovi clienti possono provare gratuitamente i modelli leggeri **`Class S` / `Class M`** (es. `Gemma 4 E4B`, `Qwen 3 8B`) a **`0 USDt`**, senza wallet né gas — ma **i Compute Worker da 8 GB vengono comunque pagati in USDt reali**:

> **Economia reale per GPU da 8 GB (`Class S/M`):**
> - **Job Pro / Pass a pagamento:** il Worker riceve l'**`80%`** del valore delle CU eseguite sul proprio Worker Vault (con Redeem on-demand o Auto-Stake).
> - **Job Try Free (`0 USDt` per l'utente):** il Worker è remunerato in **USDt reali** dal **Free-Tier Growth Pool** on-chain del Trust Network, ripartito **`70%` sulle CU Free verificate** e **`30%` come Bonus Conversione (`Free → Pro`)** quando gli utenti serviti passano a un Pass a pagamento (con protezioni anti-self-farming attive).

Vuoi far girare un Worker GPU H24 in cloud invece che sul tuo laptop? Consulta la guida dedicata per noleggiare e collegare un Worker GPU su **Vast.ai** (`RTX 3060 12 GB` / `RTX 3070` / `T4 16 GB`): [docs/CLOUD-PILOT-SETUP-GUIDE.md](CLOUD-PILOT-SETUP-GUIDE.md).
