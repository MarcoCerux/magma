# KAIZEN BOARD (Miglioramento Continuo Atomico - Ciclo PDCA)

## Template Standard Kaizen Card
- **ID:** KZ-XXX
- **Collegato a Roadmap:** RM-XX
- **Titolo:** [Azione atomica misurabile]
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** [Versione Base -> Versione Applicata | Tag/Commit]
- **Tracciamento Temporale:** Avvio: YYYY-MM-DD HH:MM | Fine: YYYY-MM-DD HH:MM | Durata: X min
- **Ipotesi PDCA (Plan):** Se facciamo [X], otterremo [Y misurabile] entro [tempo/rilascio].
- **Scope Tecnico:** [Frontend / Backend / Full-Stack] | **Feature Flag:** `ff_nome_flag`
- **Criteri di Accettazione (Do & Check):**
  - [ ] Criterio 1
  - [ ] Test di regressione superato su `QA Agent`
- **Esito Post-Rilascio (Act):** [Da compilare a cura di `Data Analytics Agent`]

---

## IN PROGRESS
*(Nessun task in corso — `KZ-028` (`v0.9.6-verified-stipend`) certificata ✅; infrastruttura live H24 su `https://magmafoundry.org` & `https://eu.magmafoundry.org` con Dual-Engine `@qvac/sdk` + **Tether QVAC Grid** e **Founding Worker Verified Uptime Stipend Ledger** anti-Sybil pronto per reclutare i primi 5–10 GPU Worker!)*

---

## READY FOR DEV
*(Nessun task bloccante — pronti per Lancio Pubblico, Onboarding Founding 10 GPU Workers & External Security Audit `RM-08`)*

---

## BACKLOG / NEXT

- **ID:** KZ-026
- **Collegato a Roadmap:** RM-06 / RM-08 (Post-Grant Consumer Distribution)
- **Titolo:** Installer Nativo Firmato Windows EV Authenticode (`MagmaWorkerSetup.exe`) con System Tray App
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.9.3-gamer-join` → `v0.9.4-signed-tray` *(pianificata appena arrivano i primi fondi Grant/Audit per certificato EV Code Signing)*
- **Ipotesi PDCA (Plan):** Se impacchettiamo la Local Gamer Dashboard + `reverse-ws` worker di `KZ-025` in un installer nativo firmato EV Authenticode (`MagmaWorkerSetup.exe`) con icona System Tray di Windows e auto-update firmato EIP-191, eliminiamo anche l'ultimo passo PowerShell e gli avvisi SmartScreen, massimizzando il tasso di conversione dei PC gamer mainstream.
- **Scope Tecnico:** Packaging / Desktop (`scripts/package-release.ps1`, `.github/workflows/release.yml`, EV Authenticode) | **Feature Flag:** `ff_signed_release_updater`
- **Criteri di Accettazione (Do & Check):**
  - [ ] Certificato Windows EV Authenticode configurato in GitHub Actions Secrets (`WINDOWS_CERT_PFX_B64`)
  - [ ] Installer `MagmaWorkerSetup.exe` firmato SHA-256 + RFC 3161 senza falsi positivi Defender/Norton/SmartScreen
  - [ ] Icona Windows System Tray (Stato ON/PAUSE/Gaming Auto-Pause + temperatura live + apertura Dashboard)
  - [ ] QA & Regression Gate PASS su `QA Agent`

---

## DONE & VERIFIED

### Velocity & CM Lineage Summary
| ID | Roadmap | Versione CM (`CLIENT_CONFIG_MATRIX.yaml`) | Git Tag / Commit | Avvio | Fine | Durata Attiva | QA Gate |
|---|---|---|---|---|---|---|---|
| **KZ-001** | RM-01 | `v0.1.0-mvp` *(chiusura governance su `v0.1.1`, schema `2.0.0`)* | `e01c503` | `2026-11-24 12:59` | `2026-11-24 13:05` *(sign-off `13:53`)* | `~6 min` | ✅ PASS |
| **KZ-002** | RM-01 | `v0.1.0-mvp` (`main`) | `v0.1.0-mvp` / `e01c503` | `2026-11-24 13:12` | `2026-11-24 13:17` | `~5 min` | ✅ PASS |
| **KZ-003** | RM-02 | `v0.1.0-mvp` → **`v0.1.1`** (`main`) | `v0.1.1` / `f085ccc` | `2026-11-24 13:42` | `2026-11-24 13:55` | `~6 min` *(batch 13 min)* | ✅ PASS |
| **KZ-004** | RM-02 | `v0.1.0-mvp` → **`v0.1.1`** (`main`) | `v0.1.1` / `f085ccc` | `2026-11-24 13:42` | `2026-11-24 13:55` | `~7 min` *(batch 13 min)* | ✅ PASS |
| **KZ-005** | RM-03 | `v0.1.1` → **`v0.2.0-beta`** (`main`) | `v0.2.0-beta` | `2026-11-24 16:30` | `2026-11-24 16:59` | `~14 min` *(parallelo 29 min)* | ✅ PASS |
| **KZ-006** | RM-03 | `v0.1.1` → **`v0.2.0-beta`** (`main`) | `v0.2.0-beta` | `2026-11-24 16:30` | `2026-11-24 16:59` | `~15 min` *(parallelo 29 min)* | ✅ PASS |
| **KZ-008** | RM-03.6 | `v0.2.0-beta` → **`v0.2.2-surfaces`** (`main`) | `v0.2.2-surfaces` | `2026-11-25 09:44` | `2026-11-25 09:56` | `~8 min` *(parallelo 12 min)* | ✅ PASS (`9/9`) |
| **KZ-009** | RM-03.6 | `v0.2.0-beta` → **`v0.2.2-surfaces`** (`main`) | `v0.2.2-surfaces` | `2026-11-25 09:44` | `2026-11-25 09:56` | `~4 min` *(parallelo 12 min)* | ✅ PASS (`9/9`) |
| **KZ-007** | RM-03.5 | `v0.2.2-surfaces` → **`v0.2.3-gasless`** (`main`) | `v0.2.3-gasless` | `2026-11-25 10:01` | `2026-11-25 10:12` | `~11 min` | ✅ PASS (`11/11`) |
| **KZ-010** | RM-04 | `v0.2.3-gasless` → **`v0.3.0-p2p`** (`main`) | `v0.3.0-p2p` | `2026-11-26 09:57` | `2026-11-26 10:11` | `~14 min` | ✅ PASS (`10/10`) |
| **KZ-011** | RM-05 | `v0.3.0-p2p` → **`v0.4.0-pilot`** (`main`) | `v0.4.0-pilot` | `2026-11-26 11:17` | `2026-11-26 11:29` | `~12 min` | ✅ PASS *(post P1 fix)* |
| **KZ-012** | RM-06 | `v0.4.0-pilot` → **`v0.4.1-l2-pilot`** (`main`) | `v0.4.1-l2-pilot` | `2026-11-26 11:35` | `2026-11-26 11:55` | `~8 min` *(esclusi ~10 min bridge L1→L2)* | ✅ PASS *(6/6 E2E L2)* |
| **KZ-013** | RM-07 | `v0.4.1-l2-pilot` → **`v0.5.0-harness`** (`main`) | `v0.5.0-harness` | `2026-11-26 12:45` | `2026-11-26 13:02` | `17 min` | ✅ PASS (`0 P0, 0 P1`) |
| **KZ-014** | RM-06 | `v0.5.0-harness` → **`v0.5.1-prod-wallet`** (`main`) | `v0.5.1-prod-wallet` | `2026-11-26 13:59` | `2026-11-26 14:04` | `5 min` | ✅ PASS *(4/4 CMDB)* |
| **KZ-015** | RM-07.5 | `v0.5.1-prod-wallet` → **`v0.6.0-oss-launch`** (`main`) | `v0.6.0-oss-launch` | `2026-11-26 14:59` | `2026-11-26 15:17` | `18 min` | ✅ PASS *(OSS & PII Audit)* |
| **KZ-016** | RM-07.6 | `v0.6.0-oss-launch` → **`v0.6.1-qvac-psy`** (`main`) | `v0.6.1-qvac-psy` | `2026-11-26 17:14` | `2026-11-26 17:51` | `37 min` | ✅ PASS *(15 Slide IT+EN)* |
| **KZ-017** | RM-07.7 | `v0.6.1-qvac-psy` → **`v0.7.0-landing-pages`** (`main`) | `v0.7.0-landing-pages` | `2026-11-30 10:32` | `2026-11-30 10:43` | `11 min` | ✅ PASS *(85/85 EN/IT, IPFS OK)* |
| **KZ-018** | RM-07.8 | `v0.7.0-landing-pages` → **`v0.7.1-plan-studio`** (`main`) | `v0.7.1-plan-studio` | `2026-11-30 11:36` | `2026-11-30 11:47` | `11 min` | ✅ PASS *(6/6 ABI, 228/228 i18n)* |
| **KZ-019** | RM-08 | `v0.7.1-plan-studio` → **`v0.8.0-audit-ready`** (`main`) | `v0.8.0-audit-ready` | `2026-11-30 12:00` | `2026-11-30 12:11` | `11 min` | ✅ PASS *(14/14 Forge + 256 fuzz)* |
| **KZ-020** | RM-07.9 | `v0.8.0-audit-ready` → **`v0.8.1-fair-routing`** (`main`) | `v0.8.1-fair-routing` | `2026-11-30 13:51` | `2026-11-30 13:59` | `8 min` | ✅ PASS *(40/40 Rust, <1e-9 parity)* |
| **KZ-021a** | RM-07.10 | `v0.8.1-fair-routing` → **`v0.8.2-pricing-calibration`** (`main`) | `v0.8.2-pricing-calibration` | `2026-12-03 13:25` | `2026-12-03 13:32` | `7 min` | ✅ PASS *(0 diff Sol, 30× XL)* |
| **KZ-021b** | RM-07.11 | `v0.8.2-pricing-calibration` → **`v0.9.0-freemium-pool`** (`main`) | `v0.9.0-freemium-pool` | `2026-12-03 13:34` | `2026-12-03 13:49` | `15 min` | ✅ PASS *(23,893 B EIP-170, 20/20 Forge)* |
| **KZ-022** | RM-06 / RM-07.12 | `v0.9.0-freemium-pool` → **`v0.9.1-audit-pack-sync`** (`main`) | `v0.9.1-audit-pack-sync` | `2026-12-03 14:00` | `2026-12-03 14:33` | `~14 min` *(parallelo `22 min`)* | ✅ PASS *(6/6 L2, 148/148 site, 40/40 WP)* |
| **KZ-023** | RM-08 | `v0.9.0-freemium-pool` → **`v0.9.1-audit-pack-sync`** (`main`) | `v0.9.1-audit-pack-sync` | `2026-12-03 14:06` | `2026-12-03 14:33` | `~8 min` *(parallelo `22 min`)* | ✅ PASS *(SHA-256 match, 0 diff Sol)* |
| **KZ-024** | RM-06 | `v0.9.1-audit-pack-sync` → **`v0.9.2-cloud-pilot`** (`main`) | `v0.9.2-cloud-pilot` | `2026-12-17 14:36` | `2026-12-17 14:52` | `~16 min` | ✅ PASS *(15/15 Node, 16/16 403, 176/176 site)* |
| **KZ-025** | RM-06 | `v0.9.2-cloud-pilot` → **`v0.9.3-gamer-join`** (`main`) | `v0.9.3-gamer-join` | `2026-12-18 18:11` | `2026-12-18 18:22` | `~11 min` | ✅ PASS *(7/7 Reverse-WS E2E, 6/6 Cloud, 190/190 site)* |
| **KZ-027** | RM-06 / RM-07 | `v0.9.3-gamer-join` → **`v0.9.5-qvac-grid-adapter`** (`main`) | `v0.9.5-qvac-grid-adapter` | `2026-12-22 13:02` | `2026-12-22 13:09` | `~7 min` | ✅ PASS *(47/47 Rust, 20/20 Forge, 5/5 Grid E2E, 8/8 WS E2E)* |
| **KZ-028** | RM-06 | `v0.9.5-qvac-grid-adapter` → **`v0.9.6-verified-stipend`** (`main`) | `v0.9.6-verified-stipend` | `2026-12-22 18:18` | `2026-12-22 18:36` | `~14 min` | ✅ PASS *(47/47 Rust, 20/20 Forge, 10/10 Stipend E2E, 21/21 Node)* |

*Totale Cicli `RM-01`..`RM-08` (**28 Kaizen Card chiuse**): **~316 min** di esecuzione attiva complessiva su **23 rilasci certificati** (`v0.1.0-mvp` → ... → `v0.9.5-qvac-grid-adapter` → `v0.9.6-verified-stipend`).*

---

- **ID:** KZ-001
- **Collegato a Roadmap:** RM-01
- **Titolo:** Baseline Audit architetturale, strategico e CMDB dell'MVP `v0.1.0-mvp`
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.0-mvp` (chiusura governance su `v0.1.1`, `CLIENT_CONFIG_MATRIX.yaml` schema `2.0.0`, commit `e01c503`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 12:59` | Fine: `2026-11-24 13:05` (sign-off finale `13:53`) | Durata attiva: `~6 min`
- **Ipotesi PDCA (Plan):** Se completiamo la mappatura reale di codebase (`7 crate Rust`, `MagmaComputeEscrow.sol`, `magma-console-server.mjs`), configurazioni e roadmap in artefatti sincronizzati, otterremo il 100% di allineamento tra tutti i sub-agent e zero gap non tracciati prima di avviare lo sprint `RM-01`/`RM-02` entro il rilascio `v0.1.0-mvp`.
- **Scope Tecnico:** Governance / Full-Stack Documentation | **Feature Flag:** `N/A (Baseline Governance)`
- **Criteri di Accettazione (Do & Check):**
  - [x] `workspace/ARCHITECTURE.md` creato e validato sullo stato reale di contratti Solidity, crate Rust e Web Console Node/QVAC
  - [x] `workspace/CLIENT_CONFIG_MATRIX.yaml` configurato con baseline `v0.1.0-mvp`, toolchain pins, feature flag registry e profili ambiente/cliente iniziali (YAML validato)
  - [x] `workspace/LIVING_ROADMAP.md` aggiornato al `2026-11-24` con North Star Metric, `NOW` (`RM-01`/`RM-02`), `NEXT` (`RM-03`/`RM-04`/`RM-05`) e `LATER`
  - [x] `workspace/KAIZEN_BOARD.md` popolato con card atomiche PDCA (`KZ-002`..`KZ-006`) allineate ai flag canonici del CMDB
  - [x] Approvazione Founder su Roadmap/Kaizen prioritari + chiusura via QA regression (`KZ-002`)
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.1.1` — `19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `0 hardcoded secrets`, `114/114 i18n`). Founder approvato NSM e Roadmap il `2026-11-24`.

- **ID:** KZ-002
- **Collegato a Roadmap:** RM-01
- **Titolo:** Inizializzazione Git repository, `.gitignore` pulito, tag `v0.1.0-mvp` e script QA regression one-command
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.0-mvp` (`main`, commit `e01c503`, tag `v0.1.0-mvp`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 13:12` | Fine: `2026-11-24 13:17` | Durata attiva: `~5 min` *(incluso 1 min conferma identità Git)*
- **Ipotesi PDCA (Plan):** Se inizializziamo il repository Git escludendo log/artefatti spuri, fissiamo il tag `v0.1.0-mvp` e automatizziamo l'intera suite di test in un unico comando, ridurremo a `< 2 minuti` il tempo di verifica pre-rilascio eliminando il 100% dei file temporanei dal tracking entro lo sprint corrente.
- **Scope Tecnico:** DevOps / QA Automation (Full-Stack) | **Feature Flag:** `N/A (Repo & CI Baseline)`
- **Criteri di Accettazione (Do & Check):**
  - [x] Repository Git inizializzato su branch `main` con commit baseline e tag annotato `v0.1.0-mvp`
  - [x] `.gitignore` aggiornato e verificato: nessun file log spurio (`*.log`, `*.err.log`, es. `anvil.log`, `qvac-server.log`, `trust-node*.log`, `worker-*.log`), binari `.tools/`, `target/`, `out/`, `cache/`, `broadcast/` o `node_modules/` risulta tracciato in `git status`
  - [x] Script one-command QA regression (es. `scripts/qa-regression.ps1`) esegue in sequenza e con exit-code rigoroso: `cargo test` (`19` test Rust), `forge test` (`6` test Solidity) e check sintattico Node (`node --check qvac-runtime/magma-console-server.mjs` e `magma-qvac-server.mjs`)
  - [x] Test di regressione superato al 100% (`19 Rust + 6 Forge + Node syntax`) e certificato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.1.1` — `19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `0 hardcoded secrets`, `114/114 i18n`).

- **ID:** KZ-003
- **Collegato a Roadmap:** RM-02
- **Titolo:** Caricamento dinamico dei Feature Flag da `CLIENT_CONFIG_MATRIX.yaml` in `magma-console-server.mjs`
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.0-mvp` → **`v0.1.1`** (`main`, commit `f085ccc`, tag `v0.1.1`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 13:42` | Fine: `2026-11-24 13:55` | Durata attiva: `~6 min` *(eseguito in batch con KZ-004 + QA Gate & Release: 13 min totali)*
- **Ipotesi PDCA (Plan):** Se carichiamo i feature flag a runtime dal profilo selezionato (`MAGMA_CLIENT_PROFILE`, default `internal-staging`) in `workspace/CLIENT_CONFIG_MATRIX.yaml`, potremo abilitare o isolare funzionalità per singolo ambiente/cliente con `0` modifiche al codice sorgente entro il rilascio `v0.1.1`.
- **Scope Tecnico:** Backend (`qvac-runtime/magma-console-server.mjs`) | **Feature Flag:** `ff_dynamic_client_config`
- **Criteri di Accettazione (Do & Check):**
  - [x] Il server Console legge `workspace/CLIENT_CONFIG_MATRIX.yaml` all'avvio in base a `MAGMA_CLIENT_PROFILE` (fallback sicuro su `internal-staging`) senza dipendenze non dichiarate (riuso pacchetto `yaml` già presente in `qvac-runtime`)
  - [x] Helper `isFeatureEnabled(flagName)` gestisce correttamente `all_experimental_features` e singoli flag puntuali per cliente
  - [x] Endpoint `/health` espone `client_profile`, `deployed_version` e lista `active_feature_flags` (senza esporre segreti)
  - [x] Test manuale/automatico verifica il cambio di comportamento su almeno 1 flag disabilitato in un profilo di test + test di regressione superato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.1.1` — `19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `0 hardcoded secrets`, `114/114 i18n`).

- **ID:** KZ-004
- **Collegato a Roadmap:** RM-02
- **Titolo:** Esternalizzazione chiavi/profili RPC via `.env` sicuro e rimozione private key hardcoded dalla Console
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.0-mvp` → **`v0.1.1`** (`main`, commit `f085ccc`, tag `v0.1.1`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 13:42` | Fine: `2026-11-24 13:55` | Durata attiva: `~7 min` *(eseguito in batch con KZ-003 + QA Gate & Release: 13 min totali)*
- **Ipotesi PDCA (Plan):** Se rimuoviamo l'oggetto `DEV` con le 5 private key hardcoded da `qvac-runtime/magma-console-server.mjs` spostando RPC, indirizzi contratti e chiavi in variabili d'ambiente/`.env` non tracciato, porteremo a `0` i segreti esposti nel codice sorgente e abiliteremo lo switch sicuro Anvil/Testnet entro il rilascio `v0.1.1`.
- **Scope Tecnico:** Backend / Security (`qvac-runtime/magma-console-server.mjs`, `.env.example`, `scripts/start-magma.ps1`) | **Feature Flag:** `ff_externalized_env_secrets`
- **Criteri di Accettazione (Do & Check):**
  - [x] Nessuna private key hardcoded (`0xac09...`, `0x59c6...`, `0x5de4...`, `0x7c85...`, `0x47e1...`) presente in `qvac-runtime/magma-console-server.mjs` (verificato con grep/secret scan = `0` match)
  - [x] Creato `.env.example` documentato con tutte le variabili richieste (`MAGMA_RPC_URL`, `MAGMA_USDT_ADDR`, `MAGMA_ESCROW_ADDR`, indirizzi/chiavi di ruolo per ambiente dev) e aggiunto `.env` a `.gitignore`
  - [x] Metering CU autoritativo lato server in `magma-console-server.mjs` (non più fidandosi di `consumed_cu` inviato dal browser in `POST /session/close`) + pin esatto di `@qvac/sdk` (`0.24.0`) e `@qvac/cli` (`0.19.0`) in `qvac-runtime/package.json`
  - [x] Validazione fail-fast all'avvio del server: se mancano variabili critiche (`MAGMA_RPC_URL`, `MAGMA_ESCROW_ADDR`, `MAGMA_USDT_ADDR` o signer richiesto), il processo termina con errore esplicito senza stampare segreti nei log
  - [x] Compatibilità retroattiva mantenuta con lo script locale di avvio (`scripts/start-magma.ps1`) e test di regressione superato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.1.1` — `19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `0 hardcoded secrets`, `114/114 i18n`).

- **ID:** KZ-005
- **Collegato a Roadmap:** RM-03
- **Titolo:** Integrazione Tether WDK SDK per wallet BIP-39 client/worker e firma non-custodial su Testnet
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.1` → **`v0.2.0-beta`** (`main`, tag `v0.2.0-beta`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 16:30` | Fine: `2026-11-24 16:59` | Durata Attiva: `~14 min` *(eseguito in parallelo con KZ-006 + QA Gate + E2E Sepolia: 29 min wall-clock totali)*
- **Ipotesi PDCA (Plan):** Se integriamo `@tetherto/wdk-wallet-evm` con derivazione BIP-39/BIP-44 (`m/44'/60'/0'/0/0`) per generare/importare wallet non-custodial client e worker, elimineremo la dipendenza da `cast.exe --private-key` per la firma delle transazioni utente raggiungendo il `100%` di compatibilità seed tra Console Node e `magma-ledger` Rust entro `v0.2.0-beta`.
- **Scope Tecnico:** Full-Stack (`qvac-runtime/`, `web/index.html`, `crates/magma-ledger`) | **Feature Flag:** `ff_real_wdk_wallet`
- **Criteri di Accettazione (Do & Check):**
  - [x] Integrazione `@tetherto/wdk-wallet-evm` protetta da feature flag `ff_real_wdk_wallet` per creazione/importazione mnemonica BIP-39 e derivazione indirizzo `m/44'/60'/0'/0/0`
  - [x] Verifica incrociata deterministica: la stessa frase BIP-39 genera il medesimo indirizzo EVM sia in Tether WDK (Node) sia in `crates/magma-ledger` (Rust `alloy`)
  - [x] Firma e broadcast non-custodial di almeno 2 operazioni core (`subscribe` lato client e `claimTask`/`redeemWorkerEarnings` lato worker) su RPC EVM configurato, con seed mai persistito in chiaro nei log o nel repo
  - [x] Test di regressione (inclusa modalità legacy con flag off su Anvil) superato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.2.0-beta` — E2E WDK Settle TX `0x092632...` certificata live su Ethereum Sepolia, `20/20 Rust`, `8/8 Foundry`).

- **ID:** KZ-006
- **Collegato a Roadmap:** RM-03
- **Titolo:** Deploy contratti `MagmaComputeEscrow` + `MockUSDT` su Testnet pubblica (Sepolia) con verifica Explorer
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.1.1` → **`v0.2.0-beta`** (`main`, tag `v0.2.0-beta`)
- **Tracciamento Temporale:** Avvio: `2026-11-24 16:30` | Fine: `2026-11-24 16:59` | Durata Attiva: `~15 min` *(eseguito in parallelo con KZ-005 + QA Gate + Deploy Sepolia 14/14 TX + E2E 6/6 TX)*
- **Ipotesi PDCA (Plan):** Se effettuiamo il deploy riproducibile di `MagmaComputeEscrow.sol` e `MockUSDT.sol` su Sepolia con sorgenti verificate su Etherscan/Blockscout e profili registrati nella CM Matrix, consentiremo a worker e tester esterni di validare almeno 1 ciclo completo di cottimo/settlement su blockchain pubblica entro `v0.2.0-beta`.
- **Scope Tecnico:** Smart Contracts / DevOps (`contracts/script/`, `foundry.toml`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_sepolia_testnet_settlement`
- **Criteri di Accettazione (Do & Check):**
  - [x] Hardening `MagmaComputeEscrow.sol`: adozione wrapper `SafeERC20` low-level (compatibile con Tether USDt Mainnet non-standard senza return `bool`), guardia temporale on-chain su `settleEpochBreakage()` e verifica governance
  - [x] Script Foundry dedicato (es. `contracts/script/DeployTestnetMagma.s.sol`) parametrizza Chain ID, RPC e deployer esclusivamente via `.env` (zero chiavi nel sorgente)
  - [x] `MockUSDT` e `MagmaComputeEscrow` deployati su Sepolia con codice sorgente verificato pubblicamente (link Etherscan o Blockscout documentato) e Trust Network iniziale bootstrap configurato
  - [x] Indirizzi contratti e profilo `sepolia-alpha` registrati con `ff_sepolia_testnet_settlement` (coordinato con `Configuration Management Agent`)
  - [x] Eseguita e tracciata almeno 1 transazione end-to-end verificata su Sepolia (`subscribe` -> `dispatchSubscriptionTask` -> `claimTask` -> `submitResult` -> `verifyAndSettleProRata`) + test di regressione Forge (`8/8`) e Rust (`20/20`) superati su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.2.0-beta` — Deploy Sepolia 14/14 TX + E2E 6/6 TX: `MockUSDT 0x73d0b9...`, `MagmaComputeEscrow 0x94ee3f...`, Settle TX `0x092632...`, `20/20 Rust`, `8/8 Foundry`).

- **ID:** KZ-008
- **Collegato a Roadmap:** RM-03.6
- **Titolo:** Separazione UI in 4 superfici isolate per ruolo (`/app`, `/stake`, `/worker`, `/operator`, `/` Launcher) con guardie API per ruolo
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.2.0-beta` → **`v0.2.2-surfaces`** (`main`, tag `v0.2.2-surfaces`)
- **Tracciamento Temporale:** Avvio: `2026-11-25 09:44` | Fine: `2026-11-25 09:56` | Durata Attiva: `~8 min` *(in parallelo con KZ-009 + QA Gate: 12 min wall-clock totali)*
- **Ipotesi PDCA (Plan):** Se separiamo la Console monolitica in 4 entry-point dedicati per ruolo (`/app` Client AI, `/stake` Staking Portal interattivo, `/worker` Worker Desktop UI, `/operator` Host Admin + `/` Role Launcher) protetti da guardie API per ruolo, azzereremo l'esposizione di controlli impropri tra attori e renderemo eseguibili end-to-end su Sepolia le azioni reali di Delegated Staking (`delegateStake` / `claimStakerRewards` / `requestUnbonding`) entro `v0.2.2-surfaces`.
- **Scope Tecnico:** Full-Stack (`web/`, `web/locales/{it,en}.json`, `qvac-runtime/magma-console-server.mjs`) | **Feature Flag:** `ff_role_separated_surfaces`
- **Criteri di Accettazione (Do & Check):**
  - [x] 5 route dedicate attive e isolate dietro feature flag `ff_role_separated_surfaces`: `/` (Role Launcher), `/app` (Client AI con flusso "Compra Pass Mensile" separato da chat/cottimo), `/stake` (Staking Portal interattivo con azioni reali `delegateStake`, `claimStakerRewards`, `requestUnbonding` su Sepolia), `/worker` (Worker Desktop UI con telemetria GPU, HITL, Vault redeem/restake/auto-stake) e `/operator` (Host Admin Dashboard per gestione Trust Network, Breakage e fee)
  - [x] Guardie API per ruolo (enforcement server-side su `magma-console-server.mjs`): nessuna superficie può invocare endpoint amministrativi o di altri ruoli non autorizzati (`403 Forbidden` esplicito)
  - [x] Parità completa i18n `IT`/`EN` su tutte le nuove viste (`166/166` chiavi) e retrocompatibilità preservata con flag off
  - [x] Test di regressione completo (`20/20 Rust`, `8/8 Foundry`, check sintassi Node, `0 hardcoded secrets`, parità i18n `IT`/`EN`) superato con **QA Gate: PASS** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS (`9/9`)** (`v0.2.2-surfaces` — Role Launcher `/`, 4 superfici `/app`, `/stake`, `/worker`, `/operator`, Role API Guard `403`, `166/166` i18n).

- **ID:** KZ-009
- **Collegato a Roadmap:** RM-03.6
- **Titolo:** Packaging Docker H24 per `magma-trust-node` (`Dockerfile` multi-stage Rust, `docker-compose.operator.yml` e guida VPS)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.2.0-beta` → **`v0.2.2-surfaces`** (`main`, tag `v0.2.2-surfaces`)
- **Tracciamento Temporale:** Avvio: `2026-11-25 09:44` | Fine: `2026-11-25 09:56` | Durata Attiva: `~4 min` *(in parallelo con KZ-008 + QA Gate: 12 min wall-clock totali)*
- **Ipotesi PDCA (Plan):** Se confezioniamo `magma-trust-node` in un'immagine Docker multi-stage Rust leggera (zero dipendenze GPU) con `docker-compose.operator.yml` e guida di deploy VPS H24, ridurremo a `< 5 minuti` il tempo di attivazione di un nuovo Trusted Advisor su qualsiasi VPS standard Linux entro `v0.2.2-surfaces`.
- **Scope Tecnico:** DevOps / Backend Rust (`Dockerfile`, `docker-compose.operator.yml`, `.dockerignore`, `docs/`) | **Feature Flag:** `N/A (Operator Packaging)`
- **Criteri di Accettazione (Do & Check):**
  - [x] `Dockerfile` multi-stage Rust per `magma-trust-node` produce un'immagine runtime minimale (non-root, senza toolchain né dipendenze GPU/CUDA) con healthcheck HTTP nativo (`/health`)
  - [x] `docker-compose.operator.yml` parametrizzato esclusivamente via `.env` (RPC, indirizzi contratti, profili CMDB, porte, restart policy `unless-stopped`) con `0` segreti o chiavi private hardcoded nell'immagine o nel compose
  - [x] Guida operativa sintetica per avvio VPS H24 (requisiti hardware CPU-only, setup `.env`, `docker compose up -d`, verifica healthcheck & log)
  - [x] Validazione build/sintassi configurazioni Docker + suite completa di regressione (`20/20 Rust`, `8/8 Foundry`, Node syntax, secret scan = `0`) superata con **QA Gate: PASS** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS (`9/9`)** (`v0.2.2-surfaces` — Docker H24 `magma-trust-node` certificato).

- **ID:** KZ-007
- **Collegato a Roadmap:** RM-03.5
- **Titolo:** Zero-ETH Onboarding: separazione UI "Compra Pass Mensile" vs "Apri Cottimo", profilo L2 EVM & Tether WDK Gasless (`ERC-4337 / EIP-7702`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.2.2-surfaces` → **`v0.2.3-gasless`** (`main`, tag `v0.2.3-gasless`)
- **Tracciamento Temporale:** Avvio: `2026-11-25 10:01` | Fine: `2026-11-25 10:12` | Durata Attiva: `~11 min`
- **Ipotesi PDCA (Plan):** Se separiamo in Console l'acquisto del Pass Mensile dall'apertura del Cottimo, aggiungiamo un profilo CMDB su L2 EVM testnet (Arbitrum Sepolia `421614`) e integriamo `@tetherto/wdk-wallet-evm-erc-4337` con Paymaster sponsored + USDt ERC-20, azzereremo il requisito di ETH nativo (`0 ETH` richiesti a Client e Worker) abbattendo il *Crypto UX Cliff* e i costi gas per sessione entro `v0.2.3-gasless`.
- **Scope Tecnico:** Full-Stack (`web/`, `web/locales/{it,en}.json`, `qvac-runtime/`, `scripts/`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_wdk_gasless_usdt`
- **Criteri di Accettazione (Do & Check):**
  - [x] Separazione esplicita nella Web Console UI (con piena parità i18n `IT`/`EN`) dei due flussi **"Compra Pass Mensile"** (`subscribe` una tantum ogni 30gg) vs **"Apri Cottimo"** (`dispatchSubscriptionTask` / `claimTask` su Pass già attivo) per eliminare transazioni ridondanti e risparmiare gas
  - [x] Profilo CMDB L2 EVM Testnet (`arbitrum-sepolia-gasless`, Chain ID `421614`) aggiunto in `workspace/CLIENT_CONFIG_MATRIX.yaml` con RPC L2, indirizzi `USDT0`/`MockUSDT`, `MagmaComputeEscrow` e Bundler/Paymaster configurati via `.env` (zero segreti nel codice)
  - [x] Integrazione `@tetherto/wdk-wallet-evm-erc-4337@1.0.0-beta.26` (Safe Smart Accounts Zero-ETH + Paymaster sponsored e USDt ERC-20) protetta da feature flag `ff_wdk_gasless_usdt`, con deploy live Arbitrum Sepolia + Paymaster pronto via `wdk-keygen --network arbitrum-sepolia` + `scripts/deploy-arbitrum-sepolia.ps1`
  - [x] Compatibilità retroattiva preservata con `ff_wdk_gasless_usdt` disabilitato sui profili esistenti (`internal-staging` Anvil e `sepolia-alpha` EOA)
  - [x] Test di regressione completo (`20/20 Rust`, `8/8 Foundry`, check sintassi Node, `0 hardcoded secrets`, parità i18n `IT`/`EN`) superato con **QA Gate: PASS (`11/11`)** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS (`11/11`)** (`v0.2.3-gasless` — `@tetherto/wdk-wallet-evm-erc-4337@1.0.0-beta.26`, Safe Smart Accounts Zero-ETH, Paymaster sponsored + USDt ERC-20, Arbitrum Sepolia `421614`; deploy live pronto via `wdk-keygen --network arbitrum-sepolia` + `scripts/deploy-arbitrum-sepolia.ps1`).

- **ID:** KZ-010
- **Collegato a Roadmap:** RM-04
- **Titolo:** Multi-Worker P2P Discovery, Heartbeat firmati WDK & Spot-Check Anti-Downgrade su `magma-trust-node`
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.2.3-gasless` → **`v0.3.0-p2p`** (`main`, tag `v0.3.0-p2p`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 09:57` | Fine: `2026-11-26 10:11` | Durata Attiva: `~14 min`
- **Ipotesi PDCA (Plan):** Se abilitiamo su `magma-trust-node` e `magma-worker` la registrazione multi-worker con heartbeat firmati crittograficamente (chiave BIP-39 WDK), routing model-aware con failover automatico tra `>= 2` nodi e spot-check deterministico anti-downgrade (su seed/output/telemetria anti-Sybil), potremo orchestrare più GPU indipendenti garantendo `0%` Model-Downgrade e SLA continuo entro `v0.3.0-p2p`.
- **Scope Tecnico:** Full-Stack Rust & Node (`crates/magma-trust-node`, `crates/magma-worker`, `crates/magma-core`, `crates/magma-telemetry`, `qvac-runtime/`, `web/`) | **Feature Flag:** `ff_multi_worker_p2p`
- **Criteri di Accettazione (Do & Check):**
  - [x] Discovery & Heartbeat firmati WDK (EIP-191, protetti da `ff_multi_worker_p2p`): ogni `magma-worker` firma periodicamente il proprio `CapabilityProfile` (GPU, VRAM libera, `T_GPU`, `ModelClass`, nonce/timestamp anti-replay) e `magma-trust-node` verifica firma crittografica e TTL escludendo automaticamente nodi stale o non verificati
  - [x] Routing multi-worker model-aware + failover automatico termico/TTL: con `>= 2` worker registrati (`Class S`/`M`/`L`), `magma-trust-node` instrada esclusivamente su worker idonei (downgrade vietato) ed esegue failover trasparente se un nodo supera la soglia termica (`T_GPU > 78°C`) o perde l'heartbeat
  - [x] Spot-Check deterministico Anti-Downgrade & Anti-Sybil Telemetry: challenge periodica / random su prompt deterministico + controlli coerenza telemetria hardware, con marcatura/quarantena automatica (`slash_candidate`) dei worker anomali e hook pronto per `slashForFraud()`
  - [x] Integrazione P2P/Relay compatibile NAT (`HolepunchRelay`) + Operator P2P Mesh UI e retrocompatibilità preservata con `ff_multi_worker_p2p` disabilitato
  - [x] Test unitari/integrazione multi-worker + suite completa di regressione (`29/29` Rust pure-`std`, `8/8` Foundry, Node syntax, `0 hardcoded secrets`, i18n) certificata con **QA Gate: PASS (`10/10`)** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS (`10/10`)** (`v0.3.0-p2p` — `29/29` Rust pure-`std`, `8/8` Foundry, EIP-191 WDK Signed Heartbeats, Failover Multi-Worker termico/TTL, Anti-Sybil Telemetry, Spot-Check Anti-Downgrade + Quarantine/`slash_candidate`, `HolepunchRelay`, Operator P2P Mesh UI).

- **ID:** KZ-011
- **Collegato a Roadmap:** RM-05
- **Titolo:** Packaging Produzione Cross-Platform, Checksum/Code Signing Pipeline & Worker Auto-Updater/Onboarding (`< 3 min`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.3.0-p2p` → **`v0.4.0-pilot`** (`main`, tag `v0.4.0-pilot`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 11:17` | Fine: `2026-11-26 11:29` | Durata Attiva: `~12 min`
- **Ipotesi PDCA (Plan):** Se introduciamo una pipeline di packaging riproducibile Windows/Linux con manifest `SHA-256` firmato + supporto Code Signing Authenticode, un flusso di onboarding guidato Worker (`< 3 min` con pre-flight GPU/HITL) e un modulo Auto-Updater con verifica crittografica prima della sostituzione del binario, porteremo a `0` i blocchi di installazione/AV nei pilot e ridurremo a `< 3 min` il *Time-to-First-Heartbeat* dei nuovi Worker entro `v0.4.0-pilot`.
- **Scope Tecnico:** DevOps / Rust / Packaging (`scripts/`, `.github/workflows/`, `crates/magma-worker`, `qvac-runtime/`, `workspace/CLIENT_CONFIG_MATRIX.yaml`, `docs/`) | **Feature Flag:** `ff_signed_release_updater`
- **Criteri di Accettazione (Do & Check):**
  - [x] Pipeline CI/CD cross-platform GitHub Actions (`windows-x64`, `linux-x64`) + script packaging per `magma-worker` e `magma-trust-node` con `SHA256SUMS`, `release-manifest.json` firmato EIP-191 e hook Authenticode EV/OV (`signtool` via CI secrets, zero chiavi o certificati nel repo)
  - [x] Modulo Auto-Updater atomico Rust + Node protetto da feature flag `ff_signed_release_updater`: verifica obbligatoria `SHA-256` + firma EIP-191 del manifest canonico (incluso fix P1 su `url` + `signReleaseManifest` E2E intercettato dal QA Gate) e rollback atomico in caso di errore/corruzione
  - [x] Flusso di Pilot Onboarding guidato (`< 3 min`, Windows PowerShell + Linux shell) con auto-discovery GPU/VRAM (`nvidia-smi`), wallet WDK BIP-39, policy HITL termica e verifica primo heartbeat firmato verso `magma-trust-node`
  - [x] Compatibilità retroattiva preservata con `ff_signed_release_updater` disabilitato e test di regressione completo (`35/35` Rust, `8/8` Foundry, Node syntax, `0 hardcoded secrets`, `187/187` i18n) certificato con **QA Gate: PASS definitivo** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.4.0-pilot`, post P1 fix sul manifest canonico `url` + `signReleaseManifest` E2E — GitHub Actions CI/CD Win+Linux + Authenticode EV/OV hook, `SHA256SUMS` + EIP-191 signed `release-manifest.json`, Auto-Updater atomico con rollback Rust+Node, onboarding guidato Worker `< 3 min`, `35/35` Rust, `8/8` Foundry, `187/187` i18n).

- **ID:** KZ-012
- **Collegato a Roadmap:** RM-06
- **Titolo:** Deploy live su Arbitrum Sepolia (L2 `421614`), prima transazione E2E Zero-ETH ERC-4337 Gasless e Pilot Kit (`v0.4.1-l2-pilot`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.4.0-pilot` → **`v0.4.1-l2-pilot`** (`main`, tag `v0.4.1-l2-pilot`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 11:35` | Fine: `2026-11-26 11:55` | Durata Attiva: `~8 min` *(esclusi ~10 min di attesa bridge L1→L2)*
- **Ipotesi PDCA (Plan):** Se eseguiamo il deploy live verificato di `MockUSDT` e `MagmaComputeEscrow` su Arbitrum Sepolia (`421614`), certifichiamo il ciclo E2E Tether WDK su L2 pubblico e predisponiamo il Pilot Kit + aggancio Paymaster ERC-4337, valideremo il settlement L2 a bassissimo costo pronto per i primi 5–10 tester pilota entro `v0.4.1-l2-pilot`.
- **Scope Tecnico:** Smart Contracts / Full-Stack L2 / Pilot Kit (`contracts/script/`, `qvac-runtime/`, `scripts/`, `workspace/CLIENT_CONFIG_MATRIX.yaml`, `docs/`) | **Feature Flag:** `ff_wdk_gasless_usdt`
- **Criteri di Accettazione (Do & Check):**
  - [x] Wallet e configurazione `.env.arbitrum-sepolia` generati in sicurezza (zero seed o private key stampate nei log o tracciate in Git)
  - [x] Contratti `MockUSDT` (`0xDD0e2ccD...`) + `MagmaComputeEscrow` (`0x8be5B00a...`) deployati e verificati su Arbitrum Sepolia (`421614`) con Trust Network bootstrap configurato
  - [x] Indirizzi contratti live registrati in `workspace/CLIENT_CONFIG_MATRIX.yaml` sotto il profilo `arbitrum-sepolia-gasless`
  - [x] `6/6` transazioni E2E Tether WDK eseguite e verificate live su Arbiscan (`Settle TX 0x53fb2458...`, `Worker Vault: 0.80 mUSDt`) + sponda ERC-4337 pronta: l'inserimento del `sponsorshipPolicyId` gratuito da `dashboard.candide.dev` (o Pimlico key) sblocca istantaneamente anche lo sponsor gasless `0 ETH`
  - [x] Test di regressione completo (`35/35` Rust, `8/8` Foundry, Node syntax, `0 hardcoded secrets`, `187/187` i18n) certificato con **QA Gate: PASS** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.4.1-l2-pilot` — Arbitrum Sepolia `421614` live: `MockUSDT 0xDD0e2ccD...`, `MagmaComputeEscrow 0x8be5B00a...`, `6/6` E2E Tether WDK verificate su Arbiscan con Settle TX `0x53fb2458...` e `Worker Vault: 0.80 mUSDt`; sponsor gasless `0 ETH` sbloccabile istantaneamente con `sponsorshipPolicyId` gratuito Candide da `dashboard.candide.dev`).

- **ID:** KZ-013
- **Collegato a Roadmap:** RM-07
- **Titolo:** Agent Harness Ecosystem: OpenAI-Compatible Gateway (`/v1/*`), Dual-Transport MCP Server (Stdio + `/mcp`) & Google Antigravity Plugin
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.4.1-l2-pilot` → **`v0.5.0-harness`** (`main`, tag `v0.5.0-harness`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 12:45` | Fine: `2026-11-26 13:02` | Durata Attiva: `17 min`
- **Ipotesi PDCA (Plan):** Se esponiamo un Gateway OpenAI-compatibile (`/v1/models`, `/v1/chat/completions`), un MCP Server Dual-Transport (Stdio + Streamable HTTP `POST /mcp` con 5 tool nativi) e il plugin nativo Google Antigravity (`plugins/magma-compute/`) protetti da `ff_agent_harness_gateway`, abiliteremo l'offload GPU decentralizzato pagato in USDt su `>= 7` agent harness standard in `< 60s` con `0%` Model-Downgrade (`HTTP 503`) entro `v0.5.0-harness`.
- **Scope Tecnico:** Full-Stack / Agent Ecosystem (`qvac-runtime/openai-bridge.mjs`, `qvac-runtime/magma-mcp-server.mjs`, `qvac-runtime/magma-console-server.mjs`, `plugins/magma-compute/`, `.agents/plugins.json`, `docs/WHITEPAPER-magma-protocol*.md`, `workspace/ARCHITECTURE.md`) | **Feature Flag:** `ff_agent_harness_gateway`
- **Criteri di Accettazione (Do & Check):**
  - [x] OpenAI-Compatible Gateway attivo dietro `ff_agent_harness_gateway` (`qvac-runtime/openai-bridge.mjs` + `magma-console-server.mjs`): `GET /v1/models` e `POST /v1/chat/completions` (streaming SSE & JSON), mapping `reasoning_effort` → Qwen 3 Fast/Deep, blocco Anti-Model-Downgrade con `HTTP 503` esplicito e header trasparenti `X-Magma-*` (compatibile drop-in con Cline, Aider, Continue, LangGraph, CrewAI, OpenHands, Goose)
  - [x] Magma MCP Server Dual-Transport conforme a MCP spec `2025-03-26`: trasporto Stdio (`qvac-runtime/magma-mcp-server.mjs`) + Streamable HTTP (`POST /mcp`) con 5 tool nativi verificati (`magma_get_network_status`, `magma_list_models`, `magma_run_inference`, `magma_check_balances_and_vault`, `magma_run_spot_check`)
  - [x] Packaging come Google Antigravity Plugin (`plugins/magma-compute/` + registrazione `.agents/plugins.json`) per offload GPU decentralizzato su Trust Network con settlement USDt via Tether WDK
  - [x] Aggiornamento sincronizzato di entrambi i Whitepaper ufficiali (`docs/WHITEPAPER-magma-protocol.md` IT e `docs/WHITEPAPER-magma-protocol.en.md` EN — `44/44` sezioni) + `workspace/ARCHITECTURE.md` alla baseline `v0.5.0-harness`
  - [x] Retrocompatibilità preservata con `ff_agent_harness_gateway` disabilitato e suite completa di regressione (`35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `0` secret) certificata con **QA Gate: PASS** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.5.0-harness` — `0 P0`, `0 P1`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, unit test OpenAI Bridge + Anti-Model-Downgrade `HTTP 503` + Stdio/HTTP MCP `2025-03-26` `5/5` tool, Antigravity Plugin schema OK, Whitepaper IT/EN `44/44` OK, `0` secret).

- **ID:** KZ-014
- **Collegato a Roadmap:** RM-06 *(FAST-TRACK / RELIABILITY)*
- **Titolo:** Production Role-Deterministic Wallet Routing (Zero Silent Fallback) + Server Crash Guard
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.5.0-harness` → **`v0.5.1-prod-wallet`** (`main`, tag `v0.5.1-prod-wallet`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 13:59` | Fine: `2026-11-26 14:04` | Durata Attiva: `5 min`
- **Ipotesi PDCA (Plan):** Se instradiamo in modo deterministico i ruoli infrastrutturali (`gov`, `operator`) sempre su Tether WDK EOA e i ruoli gasless dichiarati in CMDB (`gasless_roles`) esclusivamente su ERC-4337 Safe Smart Account con fail-loud `HTTP 502` e crash guard `unhandledRejection`, elimineremo sia il routing improprio su bundler Candide sia i crash del processo Node (mantenendo Qwen 3 carico in VRAM) entro `v0.5.1-prod-wallet`.
- **Scope Tecnico:** Backend / Reliability & CMDB (`qvac-runtime/magma-console-server.mjs`, `workspace/CLIENT_CONFIG_MATRIX.yaml`, `scripts/start-arbitrum-sepolia.ps1`) | **Feature Flag:** `ff_wdk_gasless_usdt` + `gasless_roles` (CMDB override)
- **Criteri di Accettazione (Do & Check):**
  - [x] Separazione deterministica per ruolo in `chainSend()` e `ROLE_ADDRESSES`: ruoli infrastrutturali (`gov`, `operator`) sempre su **Tether WDK EOA**; ruoli gasless dichiarati in CMDB (`gasless_roles`, es. `["client"]`) esclusivamente su **ERC-4337 Safe Smart Account fail-loud** (**zero silent fallback a EOA**)
  - [x] Errore esplicito `HTTP 502` JSON in caso di bundler/paymaster ERC-4337 non disponibile o non autorizzato + `process.on('unhandledRejection')` crash guard (il server non si spegne mai e Qwen 3 resta carico in VRAM)
  - [x] Nuovo profilo CMDB esplicito `arbitrum-sepolia-eoa` (accanto a `arbitrum-sepolia-gasless`) + switch `-Mode eoa|gasless` in `scripts/start-arbitrum-sepolia.ps1`
  - [x] QA Gate PASS (`35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `4/4` profili CMDB, zero silent fallback, 1:1 `ROLE_ADDRESSES` <-> `chainSend`, crash guard `unhandledRejection`, `0` secret) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.5.1-prod-wallet` — `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `4/4` profili CMDB, zero silent fallback, 1:1 `ROLE_ADDRESSES` <-> `chainSend`, crash guard `unhandledRejection`, `0` secret).

- **ID:** KZ-015
- **Collegato a Roadmap:** RM-07.5
- **Titolo:** Open-Source GitHub Launch Pack + Gemma 4 Class M Default (`v0.6.0-oss-launch`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.5.1-prod-wallet` → **`v0.6.0-oss-launch`** (`main`, tag `v0.6.0-oss-launch`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 14:59` | Fine: `2026-11-26 15:17` | Durata Attiva: `18 min`
- **Ipotesi PDCA (Plan):** Se impostiamo `GEMMA4_4B_MULTIMODAL_Q4_K_M` come modello default Class M su tutti i 4 profili CMDB/runtime/i18n, confezioniamo il GitHub Open-Source Launch Pack (Apache-2.0, governance, CI, templates) e certifichiamo `0` segreti/PII sull'intera storia Git, abiliteremo il lancio pubblico su GitHub in totale sicurezza accelerando l'adozione di contributor e worker pilota entro `v0.6.0-oss-launch`.
- **Scope Tecnico:** Full-Stack / OSS Governance & Security (`README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/`, `qvac-runtime/`, `web/locales/{it,en}.json`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `N/A (OSS Launch & Default Model Config)`
- **Criteri di Accettazione (Do & Check):**
  - [x] `GEMMA4_4B_MULTIMODAL_Q4_K_M` impostato come modello default Class M su tutti i `4/4` profili CMDB (`CLIENT_CONFIG_MATRIX.yaml`) + runtime (`qvac-runtime/`) + i18n `IT`/`EN` (`QWEN3_8B` mantenuto disponibile come opzionale)
  - [x] GitHub Open-Source Launch Pack completo e coerente: `README.md`, `LICENSE` (Apache-2.0), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/workflows/ci.yml`, `.github/ISSUE_TEMPLATE/*` e `.github/pull_request_template.md`
  - [x] Deep Git History Secret & PII Audit certificato su tutta la storia dei commit (`0` segreti reali in 83 file della storia Git, `0` PII/path locali su 18 file pubblici)
  - [x] QA Gate PASS definitivo (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `4/4` profili CMDB) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.6.0-oss-launch` — `0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `4/4` profili CMDB con Gemma 4 E4B default, re-check PII & Deep Git History Audit superato: `0` segreti reali in 83 file della storia Git, `0` PII/path locali su 18 file pubblici).

- **ID:** KZ-016
- **Collegato a Roadmap:** RM-07.6
- **Titolo:** Tether QVAC Psy Specialized Models + Next-Gen Qwen 3.5/3.8 Multi-Tier Catalog + Google Slides IT/EN Pitch Sync (`v0.6.1-qvac-psy`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.6.0-oss-launch` → **`v0.6.1-qvac-psy`** (`main`, tag `v0.6.1-qvac-psy`)
- **Tracciamento Temporale:** Avvio: `2026-11-26 17:14` | Fine: `2026-11-26 17:51` | Durata Attiva: `37 min`
- **Ipotesi PDCA (Plan):** Se espandiamo il catalogo multi-tier a `11` modelli includendo la famiglia nativa **Tether QVAC Psy** (`MedPsy 4B`, `TranslatePsy 4B`, `VisionPsy Nano 460M`) e i modelli next-gen `Qwen 3.5/3.8` (`9B` Class M, `27B` Class L, `177B` Class XL) con enforcement Anti-Model-Downgrade `HTTP 503` e sincronizziamo `README.md`, Whitepaper IT/EN e Pitch Deck Google Slides IT/EN, dimostreremo la prontezza di Magma per Vertical Trust Networks ad alto valore entro `v0.6.1-qvac-psy`.
- **Scope Tecnico:** Full-Stack / Model Catalog & GTM Docs (`qvac-runtime/magma-console-server.mjs`, `qvac-runtime/openai-bridge.mjs`, `qvac-runtime/magma-mcp-server.mjs`, `workspace/CLIENT_CONFIG_MATRIX.yaml`, `README.md`, `docs/WHITEPAPER-magma-protocol*.md`, Google Slides Pitch IT/EN) | **Feature Flag:** `ff_qvac_psy_specialized_catalog`
- **Criteri di Accettazione (Do & Check):**
  - [x] Catalogo multi-tier `11` modelli attivo in `magma-console-server.mjs` + `openai-bridge.mjs` + `magma-mcp-server.mjs` dietro `ff_qvac_psy_specialized_catalog`: modelli nativi **Tether QVAC Psy** (`HEALTHCARE_4B_MEDICAL_Q4_K_M` MedPsy 4B, `TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M` TranslatePsy 4B, `VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M` VisionPsy Nano 460M) + `QWEN3_5_9B_MULTIMODAL_Q4_K_M` (Class M) + `QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL` (Class L) + `QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD` (Class XL), con `GEMMA4_4B_MULTIMODAL_Q4_K_M` default (`8/8` preset `@qvac/sdk@0.24.0`) e blocco Anti-Model-Downgrade `HTTP 503` su Class L/XL
  - [x] Aggiornamento `README.md` (con live badge CI su `MarcoCerux/magma`), Whitepaper IT/EN (`45/45` sezioni `1:1` simmetriche) e CMDB (`workspace/CLIENT_CONFIG_MATRIX.yaml` con `ff_qvac_psy_specialized_catalog`)
  - [x] Allineamento live di entrambi i Pitch Deck Google Slides (IT + EN — `15` slide verificate) con link `github.com/MarcoCerux/magma`, Tether QVAC Psy Vertical Networks, Google Antigravity Plugin + MCP, Arbitrum Sepolia L2 e `v0.6.1-qvac-psy`
  - [x] QA Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, unit test QVAC Psy + Anti-Model-Downgrade `HTTP 503` su Class L/XL, `0` secret/PII) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.6.1-qvac-psy` — `0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` i18n, `8/8` preset `@qvac/sdk@0.24.0`, `11` modelli QVAC Psy + Qwen 3.5/3.8 + Anti-Downgrade `HTTP 503`, Whitepaper IT/EN `45/45`, verifica live `15` slide IT+EN su Google Slides, `0` secret/PII).

- **ID:** KZ-017
- **Collegato a Roadmap:** RM-07.7
- **Titolo:** Dual Web2 + Web3 Landing Page: GitHub Pages + IPFS-Ready `magma.crypto` (`v0.7.0-landing-pages`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.6.1-qvac-psy` → **`v0.7.0-landing-pages`** (`main`, tag `v0.7.0-landing-pages`)
- **Tracciamento Temporale:** Avvio: `2026-11-30 10:32` | Fine: `2026-11-30 10:43` | Durata Attiva: `11 min`
- **Ipotesi PDCA (Plan):** Se realizziamo una landing page statica flagship bilingue `EN`/`IT` zero-dipendenze con 100% path relativi in `site/`, automatizziamo il deploy GitHub Pages via `.github/workflows/pages.yml` e forniamo la guida in 3 step per pubblicarla su IPFS (`magma.crypto`), abiliteremo un punto di ingresso Web2+Web3 istantaneo, resiliente e privo di link rotti per pilot tester, contributor e partner entro `v0.7.0-landing-pages`.
- **Scope Tecnico:** Frontend Static / DevOps & Web3 Publishing (`site/index.html`, `site/assets/logo.svg`, `site/.nojekyll`, `.github/workflows/pages.yml`, `docs/IPFS-MAGMA-CRYPTO-DEPLOY.md`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `N/A (Static Dual Web2/Web3 Surface)`
- **Criteri di Accettazione (Do & Check):**
  - [x] Landing page statica flagship bilingue `EN`/`IT` (`site/index.html`, `site/assets/logo.svg`, `site/.nojekyll`, `85/85` chiavi site EN/IT) zero-dipendenze (`0` CDN esterni) e 100% path relativi (`0` path assoluti IPFS, compatibile sia con GitHub Pages `https://marcocerux.github.io/magma` sia con IPFS/Unstoppable Domains `magma.crypto`)
  - [x] Workflow `.github/workflows/pages.yml` YAML valido per deploy automatico di `site/` su GitHub Pages + guida `docs/IPFS-MAGMA-CRYPTO-DEPLOY.md` (3 step per pubblicare `site/` su IPFS e puntare `magma.crypto`)
  - [x] Registrazione `magma-landing-site` + `v0.7.0-landing-pages` in `workspace/CLIENT_CONFIG_MATRIX.yaml`
  - [x] QA, Security, Regression & IPFS Portability Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` app i18n, `85/85` site EN/IT, sintassi JS inline `vm.Script`, `0` XSS, `0` CDN esterni, `0` path assoluti IPFS, `pages.yml` YAML valido, `0` secret/PII) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.7.0-landing-pages` — `0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `187/187` app i18n, `85/85` site EN/IT, `0` XSS, `0` CDN esterni, `0` path assoluti IPFS, `pages.yml` YAML valido, `0` secret/PII).

- **ID:** KZ-018
- **Collegato a Roadmap:** RM-07.8
- **Titolo:** Operator Plan Studio On-Chain + Dynamic Client Plan Picker + Realistic `1 CU = 1,000 token-equivalents` Calibration (`v0.7.1-plan-studio`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.7.0-landing-pages` → **`v0.7.1-plan-studio`** (`main`, tag `v0.7.1-plan-studio`)
- **Tracciamento Temporale:** Avvio: `2026-11-30 11:36` | Fine: `2026-11-30 11:47` | Durata Attiva: `11 min`
- **Ipotesi PDCA (Plan):** Se calibriamo il metering CU a `1 CU = 1,000 token-equivalenti` (`tokens_per_cu` da CMDB), esponiamo gli endpoint on-chain per la gestione listini dietro `ff_operator_plan_studio` e forniamo l'*Operator Plan Studio* in `/operator` + selettore piani dinamico in `/app`, consentiremo agli operatori di lanciare e gestire autonomamente piani abbonamento on-chain con unit economics realistiche entro `v0.7.1-plan-studio`.
- **Scope Tecnico:** Full-Stack (`qvac-runtime/config-loader.mjs`, `qvac-runtime/magma-console-server.mjs`, `web/`, `web/locales/{it,en}.json`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_operator_plan_studio`
- **Criteri di Accettazione (Do & Check):**
  - [x] Calibrazione realistica CU in `config-loader.mjs`: `1 CU = 1,000 token-equivalenti` (`tokens_per_cu: 1000` configurabile su `4/4` profili CMDB, `cuCost = max(1, ceil(tokens * W * M / tokensPerCu))`)
  - [x] Nuovi endpoint `GET /plans`, `POST /operator/plans/create` (`createSubscriptionPlan` on-chain), `POST /operator/plans/toggle` (`setSubscriptionPlanActive` on-chain) protetti da `ff_operator_plan_studio` e `checkSurfaceAccess` (`operator` isolation) + `POST /subscribe` e `/session/open` dinamici sul `plan_id` e `included_cu` scelti (`6/6` firme ABI verificate bit-per-bit contro `MagmaComputeEscrow.json`)
  - [x] UI completa in `/operator` (*Operator Plan Studio*: form creazione listino con calcolatore live `USDt/1k CU` + tabella piani live con toggle Attivo/Pausa) e in `/app` (selettore dinamico piani live + quota CU dinamica), 100% bilingue `IT`/`EN` (`228/228` chiavi), `0` XSS
  - [x] QA Gate PASS (`0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `228/228` IT/EN i18n, `6/6` ABI selector verified, `4/4` CMDB, `0` XSS, `0` secret/PII) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.7.1-plan-studio` — `0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `8/8` Foundry, `12/12` Node, `228/228` IT/EN i18n, `6/6` firme ABI verificate bit-per-bit contro `MagmaComputeEscrow.json`, `0` XSS, `4/4` profili CMDB con `ff_operator_plan_studio` + `tokens_per_cu: 1000`, `0` secret/PII).

- **ID:** KZ-019
- **Collegato a Roadmap:** RM-08 *(Priorità: `P0 — Pre-Mainnet Blocker`)*
- **Titolo:** Mainnet Solvency Hardening (`contracts/MagmaComputeEscrow.sol` — Pre-Audit `RM-08`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.7.1-plan-studio` → **`v0.8.0-audit-ready`** (`main`, tag `v0.8.0-audit-ready`)
- **Tracciamento Temporale:** Avvio: `2026-11-30 12:00` | Fine: `2026-11-30 12:11` | Durata Attiva: `11 min`
- **Ipotesi PDCA (Plan):** Se applichiamo il vincolo on-chain di Collateral Cap `2:1` su `subscribe()`/`topUpSubscription()` e separiamo matematicamente i fondi degli abbonamenti attivi da quelli scaduti tramite bucket per-epoca (`epochSubscriptionPool[networkId][epochId]`), elimineremo a livello smart contract sia l'overselling non collateralizzato sia il rischio di drenaggio anticipato del breakage prima dell'audit esterno di sicurezza entro `v0.8.0-audit-ready`.
- **Scope Tecnico:** Smart Contracts / Security (`contracts/MagmaComputeEscrow.sol`, `contracts/test/MagmaComputeEscrow.t.sol`) | **Feature Flag:** `ff_solvency_epoch_breakage_lock`
- **Criteri di Accettazione (Do & Check):**
  - [x] **Collateral Cap 2:1 su `subscribe()` e `topUpSubscription()`:** `require(net.subscriptionPool + net.activeEscrowVolume + amount <= maxEscrowCapacity(networkId), "Exceeds Trust Network collateral capacity")` applicato e verificato su tutti i `7/7` write-site di `subscriptionPool`
  - [x] **Per-Epoch Expiry Breakage Buckets (`epochSubscriptionPool[networkId][epochId]`):** separazione matematica on-chain tra fondi di abbonamenti ancora in corso (`block.timestamp <= epochEnd`) e fondi scaduti, rendendo impossibile a `settleEpochBreakage()` liquidare fondi appartenenti ad abbonamenti non ancora scaduti
  - [x] **Suite Foundry estesa & Solvency Audit:** `14/14` Foundry inclusi `256` fuzz runs + `0` Solc warnings, `0` regressioni ABI, `35/35` Rust, `12/12` Node, `228/228` i18n, `0` secret/PII certificata con **QA Gate: PASS** su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.8.0-audit-ready` — `0 P0`, `0 P1`, `0 P2`, `35/35` Rust, `14/14` Foundry inclusi `256` fuzz runs + `0` Solc warnings, `12/12` Node, `228/228` i18n, `7/7` write-site `subscriptionPool` verificati, `0` regressioni ABI, `0` secret/PII).

- **ID:** KZ-020
- **Collegato a Roadmap:** RM-07.9
- **Titolo:** Weighted Fair Routing: Smooth Weighted Round-Robin + Load-Aware + Warm-VRAM Affinity + Sub-Linear Stake Boost (`v0.8.1-fair-routing`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.8.0-audit-ready` → **`v0.8.1-fair-routing`** (`main`, tag `v0.8.1-fair-routing`)
- **Tracciamento Temporale:** Avvio: `2026-11-30 13:51` | Fine: `2026-11-30 13:59` | Durata Attiva: `8 min`
- **Ipotesi PDCA (Plan):** Se sostituiamo il routing greedy con un algoritmo deterministico **Smooth Weighted Round-Robin (SWRR)** + **Load-Aware** + **Warm-VRAM Affinity (`1.5×`)** + **Sub-Linear Stake Boost** (cap `2.0×`) con parità `1:1` tra Rust e Node protetto da `ff_weighted_fair_routing`, garantiremo equità `25/25/25/25` su 4 PC identici, zero starvation per Worker a `0` stake, minore latenza da cold-load VRAM e piena sicurezza quarantena entro `v0.8.1-fair-routing`.
- **Scope Tecnico:** Full-Stack Rust & Node (`crates/magma-core/src/p2p.rs`, `crates/magma-trust-node/`, `qvac-runtime/p2p-mesh.mjs`, `qvac-runtime/magma-console-server.mjs`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_weighted_fair_routing`
- **Criteri di Accettazione (Do & Check):**
  - [x] Algoritmo **Smooth Weighted Round-Robin (SWRR)** + **Load-Aware** (`active_jobs < max_concurrent_jobs`, con `finally` slot-leak guard) + **Warm-VRAM Affinity (`1.5×`)** + **Sub-Linear Stake Boost** (`min(2.0, 1 + 0.25 * ln(1 + stake_usdt/100))`) implementato con parità matematica `< 1e-9` in Rust (`crates/magma-core/src/p2p.rs`, `magma-trust-node`) e Node (`qvac-runtime/p2p-mesh.mjs`, `magma-console-server.mjs`) dietro `ff_weighted_fair_routing`
  - [x] `5` nuovi unit test Rust (`40/40` Rust totali, `0` warning) + unit test Node verificando equità `25/25/25/25` su 4 PC identici, zero starvation (`30/90` vs `60/90` contro `100,000 USDt`), skip Worker occupati, Warm-VRAM boost e quarantena invariata anche con alto stake
  - [x] QA, Security, Rust↔Node Parity & Regression Gate PASS (`0 P0`, `0 P1`, `0 P2`, `40/40` Rust `0` warning, `14/14` Foundry + `256` fuzz runs, `12/12` Node, `228/228` i18n, parità Rust↔Node `< 1e-9`, `0` secret/PII) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.8.1-fair-routing` — `0 P0`, `0 P1`, `0 P2`, `40/40` Rust `0` warning, `14/14` Foundry + `256` fuzz runs, `12/12` Node, `228/228` i18n, parità matematica Rust↔Node `< 1e-9`, equità `25/25/25/25` SWRR, zero starvation `30/90` vs `60/90` contro `100,000 USDt`, `finally` slot-leak guard, `0` secret/PII).

- **ID:** KZ-021a
- **Collegato a Roadmap:** RM-07.10 *(Tranche 1 — Opzione 1A confermata)*
- **Titolo:** Market Pricing Calibration Quick Win (`10 USDt = 200,000 CU`, `50 micro-USDt/CU`, `Class XL = 30×`, zero modifiche Solidity)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.8.1-fair-routing` → **`v0.8.2-pricing-calibration`** (`main`, tag `v0.8.2-pricing-calibration`)
- **Tracciamento Temporale:** Avvio: `2026-12-03 13:25` | Fine: `2026-12-03 13:32` | Durata Attiva: `7 min`
- **Ipotesi PDCA (Plan):** Se applichiamo la calibrazione **Opzione 1A** (`10 USDt = 200,000 CU`, `tokens_per_cu: 1000`, `micro_usdt_per_cu: 50`, `Class XL = 30×`) e correggiamo `usdtMicroCost` su `/v1/chat/completions` senza toccare `MagmaComputeEscrow.sol`, otterremo listini competitivi di mercato (`$0.05/1M` Class S, `$0.20/1M` Class M, `$0.60/1M` Class L, `$1.50/1M` Class XL) a zero rischio smart contract entro `v0.8.2-pricing-calibration`.
- **Scope Tecnico:** Config / Full-Stack Non-Solidity (`workspace/CLIENT_CONFIG_MATRIX.yaml`, `qvac-runtime/`, `web/`, `web/locales/{it,en}.json`, `docs/`) | **Feature Flag:** `ff_operator_plan_studio`
- **Criteri di Accettazione (Do & Check):**
  - [x] Calibrazione **Opzione 1A** applicata su tutti i profili CMDB e runtime: Pass `10 USDt = 200,000 CU`, `tokens_per_cu: 1000`, `micro_usdt_per_cu: 50`, `Class XL = 30×` (`$0.05/$0.20/$0.60/$1.50` per 1M token)
  - [x] Fix calcolo `usdtMicroCost` su `POST /v1/chat/completions` (`qvac-runtime/openai-bridge.mjs` / `magma-console-server.mjs`) allineato a `micro_usdt_per_cu: 50`
  - [x] Zero modifiche a `contracts/MagmaComputeEscrow.sol` (`0` diff Solidity, `0` regressioni ABI)
  - [x] Aggiornamento coerente di UI (`/app` + `/operator` calcolatore), i18n `IT`/`EN` (`228/228`) e documentazione + **QA Gate: PASS** (`40/40` Rust `0` warning, `14/14` Foundry `0` warning, `12/12` Node, `0` XSS/secret) su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.8.2-pricing-calibration` — `40/40` Rust `0` warning, `14/14` Foundry `0` warning, `0` modifiche a `MagmaComputeEscrow.sol`, `12/12` Node, `228/228` i18n, `Class XL 30×`, `$0.05/$0.20/$0.60/$1.50` per 1M token, `0` XSS/secret).

- **ID:** KZ-021b
- **Collegato a Roadmap:** RM-07.11 *(Tranche 2 — Priorità: `Pre-Audit Blocker prima di RM-08` | Decisione Approvata: **`Opzione A+`**)*
- **Titolo:** Freemium Unified Network (`freeTierPool[networkId]` Opzione A+ + EIP-170 `< 24,576 B` + Rust `freemium.rs` + Node `freemium-engine.mjs` + UI `Try Free`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.8.2-pricing-calibration` → **`v0.9.0-freemium-pool`** (`main`, tag `v0.9.0-freemium-pool`)
- **Tracciamento Temporale:** Avvio: `2026-12-03 13:34` | Fine: `2026-12-03 13:49` | Durata Attiva: `15 min`
- **Ipotesi PDCA (Plan):** Se introduciamo un piano Free rate-limited su laptop 8 GB (`Class S/M`) finanziato esclusivamente dal **Free-Tier Acquisition Pool** per-network secondo architettura **`Opzione A+`** (`freeTierPool[networkId]` + `fundFreeTierPool`, `0` deficit, `0` token speculativi, bytecode EIP-170 `< 24,576 B`), controlli Operator (`freeTierActiveBps 0–10%`, `freeTierBreakageBps 0–25%`), Rust `freemium.rs` anti-self-farming, Node `freemium-engine.mjs` e payout `70%` Free CU + `30%` Conversion Attribution Bonus (`Free → Pro`), azzereremo la barriera di ingresso per nuovi utenti preparando `MagmaComputeEscrow.sol` a un **unico audit esterno** (`KZ-019` + `KZ-021b`) prima di `RM-08` entro `v0.9.0-freemium-pool`.
- **Scope Tecnico:** Full-Stack Solidity + Rust + Node + UI (`contracts/MagmaComputeEscrow.sol`, `contracts/test/`, `crates/magma-core/src/freemium.rs`, `crates/magma-trust-node/`, `qvac-runtime/freemium-engine.mjs`, `qvac-runtime/magma-console-server.mjs`, `web/`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_freemium_pool`
- **Criteri di Accettazione (Do & Check):**
  - [x] **Approvazione RFC Architetturale (Gate 0):** il Founder ha approvato **`Opzione A+`** (`freeTierPool[networkId]` + `fundFreeTierPool` + solvency hardening integrato)
  - [x] **Smart Contract Solvency & EIP-170 (`Opzione A+`):** per-network `freeTierPool[networkId]` + `fundFreeTierPool`, parametri Operator `freeTierActiveBps` (`0–10%`), `freeTierBreakageBps` (`0–25%`), garanzia matematica `0` deficit / `0` token speculativi, payout `70%` Free CU + `30%` Conversion Attribution Bonus (`Free → Pro`), mitigazione **EIP-170 `23,893 / 24,576 B` (`+683 B` margine)**, `5/5` ABI selector verificati bit-per-bit e `20/20` Foundry + `512` fuzz runs + `0` Solc warnings
  - [x] **Rust `freemium.rs` Anti-Self-Farming & Node `freemium-engine.mjs`:** routing rate-limited su `Class S/M` (8 GB) con difesa anti-self-farming (`46/46` Rust `0` warning, `13/13` Node) e route Free dedicata protetta da `ff_freemium_pool`
  - [x] **UI `/app` & `/operator`:** bottone `"Try Free (8 GB Network)"` su `/app` + pannello *Operator Growth Pool* su `/operator` (`freeTierActiveBps`, `freeTierBreakageBps`, saldo pool e conversioni `Free → Pro`), `258/258` IT/EN, `0` XSS
  - [x] **QA, Security, EIP-170 & Full Regression Gate PASS:** `0 P0`, `0 P1`, `0 P2`, `0` secret/PII — pronto per External Security Audit congiunto (`KZ-019` + `KZ-021b`) su `RM-08`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.9.0-freemium-pool` — `0 P0`, `0 P1`, `0 P2`, EIP-170 `23,893 / 24,576 B` `+683 B` margine, `20/20` Foundry + `512` fuzz runs + `0` Solc warnings, `46/46` Rust `0` warning, `13/13` Node, `258/258` IT/EN, `5/5` ABI selector verificati bit-per-bit, `0` XSS, `0` secret/PII).

- **ID:** KZ-022
- **Collegato a Roadmap:** RM-06 / RM-07.12
- **Titolo:** Live Arbitrum Sepolia `v0.9.0-freemium-pool` Re-Deployment (`6/6` E2E TX + `3%` Free-Tier Pool on-chain) & Full Docs/Whitepapers/README/Landing Sync (`v0.9.1-audit-pack-sync`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.9.0-freemium-pool` → **`v0.9.1-audit-pack-sync`** (`main`, tag `v0.9.1-audit-pack-sync`)
- **Tracciamento Temporale:** Avvio: `2026-12-03 14:00` | Fine: `2026-12-03 14:33` | Durata Attiva: `~14 min` *(parallelo `22 min` con `KZ-023`)*
- **Ipotesi PDCA (Plan):** Se ri-deployamo `v0.9.0-freemium-pool` live su Arbitrum Sepolia (`421614`) verificando `6/6` TX E2E incluso l'accantonamento on-chain del `3%` Free-Tier Pool e sincronizziamo al 100% Whitepaper IT/EN `v1.1`, `README.md`, Landing Page `site/index.html` e CMDB, garantiremo una single source of truth auditabile e coerente prima dell'audit esterno entro `v0.9.1-audit-pack-sync`.
- **Scope Tecnico:** Full-Stack L2 / Docs & CMDB (`contracts/script/`, `docs/WHITEPAPER-magma-protocol*.md`, `README.md`, `site/index.html`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_freemium_pool`
- **Criteri di Accettazione (Do & Check):**
  - [x] Re-deploy live su Arbitrum Sepolia (`421614`, costo `0.00065 ETH`): `MockUSDT 0x7c09f232...`, `MagmaComputeEscrow 0x4E111568...`
  - [x] `6/6` E2E TX verificate on-chain: `configureFreeTier(3%,10%)` (`0xa1f18cec...`) + `verifyAndSettleProRata` (`0x1abd7ad8...`) con `freeTierPool = 30,000 µUSDt` e `Worker Vault = 775,257 µUSDt`
  - [x] Sincronizzazione completa documentazione & CMDB (`v0.9.1-audit-pack-sync`): `WHITEPAPER` IT/EN `v1.1` (`40/40` heading `1:1`), `README.md`, `site/index.html` (`148/148` chiavi EN/IT, `0` XSS/`0` CDN/`0` `.crypto`) e `4/4` CMDB validi *(Nota follow-up operativo non bloccante: sync Google Slides Pitch Deck IT/EN rinviato per errore TLS Schannel locale sul download del tool `gslides`)*
  - [x] **QA Gate: PASS definitivo (`0 P0, 0 P1, 0 P2`)** certificato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.9.1-audit-pack-sync` — `0 P0`, `0 P1`, `0 P2`, `46/46` Rust `0` warning, `20/20` Foundry `512` fuzz runs + EIP-170 `23,893 / 24,576 B` `+683 B`, `13/13` Node, `258/258` Console i18n, `148/148` `site/index.html` EN/IT `0` XSS/`0` CDN/`0` `.crypto`, `40/40` Whitepaper IT/EN 1:1, `4/4` CMDB validi, `0` segreti/PII).

- **ID:** KZ-023
- **Collegato a Roadmap:** RM-08
- **Titolo:** External Security Audit Pack (`docs/AUDIT-PACK-v0.9.0.md`) per `MagmaComputeEscrow.sol` (`v0.9.0-freemium-pool`, `23,893 B` EIP-170)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.9.0-freemium-pool` → **`v0.9.1-audit-pack-sync`** (`main`, tag `v0.9.1-audit-pack-sync`)
- **Tracciamento Temporale:** Avvio: `2026-12-03 14:06` | Fine: `2026-12-03 14:33` | Durata Attiva: `~8 min` *(parallelo `22 min` con `KZ-022`)*
- **Ipotesi PDCA (Plan):** Se confezioniamo un External Security Audit Pack auto-consistente (`docs/AUDIT-PACK-v0.9.0.md`) con hash SHA-256 frozen di `MagmaComputeEscrow.sol`, `10` invarianti formali, superficie ABI completa, `1,000` extended fuzz runs e indirizzi live Arbitrum Sepolia, ridurremo i tempi di onboarding degli auditor esterni e certificheremo `KZ-019` + `KZ-021b` in un unico passaggio entro `v0.9.1-audit-pack-sync`.
- **Scope Tecnico:** Security / Smart Contract Audit Documentation (`docs/AUDIT-PACK-v0.9.0.md`, `contracts/MagmaComputeEscrow.sol` frozen) | **Feature Flag:** `N/A (External Security Audit Pack)`
- **Criteri di Accettazione (Do & Check):**
  - [x] Code freeze certificato con SHA-256 `BD3F6AD0957E0773B7D7C170A7BAA408DFE7F25FA673B5BA641AF14DAC54B5A8` verificato bit-per-bit (`0` diff sul codice Solidity, `23,893 / 24,576 B` EIP-170)
  - [x] Specifica completa in `docs/AUDIT-PACK-v0.9.0.md`: `10` Formal Invariants (`INV-01`..`INV-10`), `36` external ABI selectors, `18` custom errors, `32` events e indirizzi & TX live Arbitrum Sepolia `v0.9.0`
  - [x] `1,000` extended fuzz runs verificati con successo su Foundry
  - [x] **QA Gate: PASS definitivo (`0 P0, 0 P1, 0 P2`)** certificato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.9.1-audit-pack-sync` — `0 P0`, `0 P1`, `0 P2`, Audit Pack SHA-256 `BD3F6AD0957E...` match bit-per-bit, `0` diff Solidity, `1,000` extended fuzz runs, `20/20` Foundry + `512` fuzz runs, EIP-170 `23,893 / 24,576 B`, `0` segreti/PII).

- **ID:** KZ-024
- **Collegato a Roadmap:** RM-06
- **Titolo:** Live Cloud Pilot Setup A (Hetzner Trust Node + Vast.ai Remote GPU Worker + Public Demo Hardening + Widget *Try Magma Live*) (`v0.9.2-cloud-pilot`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.9.1-audit-pack-sync` → **`v0.9.2-cloud-pilot`** (`main`, tag `v0.9.2-cloud-pilot`)
- **Tracciamento Temporale:** Avvio: `2026-12-17 14:36` | Fine: `2026-12-17 14:52` | Durata Attiva: `~16 min`
- **Ipotesi PDCA (Plan):** Se abilitiamo la modalità Public Cloud Pilot fail-closed (`MAGMA_PUBLIC_DEMO_MODE=true`, CORS allowlist, Bearer `timingSafeEqual`, `MAGMA_NO_LOCAL_GPU=true` con dispatch NDJSON su Worker remoto), confezioniamo il pacchetto deploy Hetzner + Vast.ai (`deploy/cloud-pilot/*`) e integriamo il widget interattivo *Try Magma Live* in `site/index.html`, permetteremo a chiunque di testare live la rete Magma dal browser in `< 10 secondi` con zero esposizione di endpoint amministrativi entro `v0.9.2-cloud-pilot`.
- **Scope Tecnico:** Full-Stack Cloud Pilot / DevOps & Landing UI (`qvac-runtime/config-loader.mjs`, `qvac-runtime/magma-console-server.mjs`, `qvac-runtime/magma-qvac-worker.mjs`, `qvac-runtime/test-cloud-pilot.mjs`, `deploy/cloud-pilot/*`, `docs/CLOUD-PILOT-SETUP-GUIDE.md`, `docs/WORKER-PILOT-ONBOARDING.md`, `docs/OPERATOR-VPS-GUIDE.md`, `site/index.html`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_public_cloud_pilot`
- **Criteri di Accettazione (Do & Check):**
  - [x] Hardening Public Cloud Pilot in `qvac-runtime/` (`config-loader.mjs`, `magma-console-server.mjs`, `magma-qvac-worker.mjs`, `test-cloud-pilot.mjs`): CORS allowlist, `MAGMA_PUBLIC_DEMO_MODE=true` fail-closed `403` su `16/16` rotte mutanti + autenticazione Bearer `timingSafeEqual`, `MAGMA_NO_LOCAL_GPU=true` con remote P2P NDJSON dispatch e `GET /public/info` protetti da `ff_public_cloud_pilot`
  - [x] Pacchetto deploy `deploy/cloud-pilot/*` (`Dockerfile.trust-node`, `docker-compose.trust-node.yml`, `Caddyfile`, `Dockerfile.vast-worker`, `start-vast-worker.sh`, `.env.cloud-pilot.example`, YAML/bash/non-root PASS) + guida `docs/CLOUD-PILOT-SETUP-GUIDE.md`
  - [x] Widget interattivo *Try Magma Live* in `site/index.html` (`176/176` EN/IT, `0` XSS, `0` CDN esterni, `0` `.crypto`, path relativi IPFS-ready) + sincronizzazione guide `docs/WORKER-PILOT-ONBOARDING.md` & `docs/OPERATOR-VPS-GUIDE.md`
  - [x] **QA Gate: PASS definitivo (`0 P0, 0 P1, 0 P2`)** certificato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.9.2-cloud-pilot` — `0 P0`, `0 P1`, `0 P2`, `46/46` Rust `0` warning, `20/20` Foundry `23,893 B` EIP-170 `0` diff Solidity, `15/15` Node + `6/6` `test-cloud-pilot.mjs`, `16/16` rotte mutanti fail-closed `403` via `timingSafeEqual`, `258/258` Console i18n, `176/176` Landing `site/index.html` EN/IT `0` XSS/`0` CDN/`0` `.crypto`, `deploy/cloud-pilot/*` YAML/bash/non-root PASS, `0` segreti/PII).

- **ID:** KZ-028
- **Collegato a Roadmap:** RM-06
- **Titolo:** Founding GPU Worker Verified Uptime & Anti-Sybil Stipend Ledger (`$0.04/verified hr`, cap `$25/mo`, Live Spot-Checks 15m, Gamer & Operator Earnings UI) (`v0.9.6-verified-stipend`)
- **Versione CM (`CLIENT_CONFIG_MATRIX.yaml`):** `v0.9.5-qvac-grid-adapter` → **`v0.9.6-verified-stipend`** (`main`, tag `v0.9.6-verified-stipend`)
- **Tracciamento Temporale:** Avvio: `2026-12-22 18:18` | Fine: `2026-12-22 18:28` | Durata Attiva: `~10 min`
- **Ipotesi PDCA (Plan):** Se introduciamo uno stipendio orario garantito anti-Sybil (`$0.04/ora verificata`, cap mensile `$25/worker`) accreditato solo al superamento di spot-check live di inferenza ogni 15 minuti (`>= 25 tok/s`, latenza `<= 15s`) con contatore guadagni live stile NiceHash sulla Dashboard Gamer e pannello Ledger/Settlement sull'Operator Fleet Console, potremo reclutare i primi 5–10 Founding GPU Worker pagando quasi la metà rispetto a Vast.ai (`$0.076/h`) con zero rischio di idle-farming entro `v0.9.6-verified-stipend`.
- **Scope Tecnico:** Full-Stack Runtime & UI (`qvac-runtime/uptime-stipend-ledger.mjs`, `qvac-runtime/magma-console-server.mjs`, `qvac-runtime/reverse-ws.mjs`, `qvac-runtime/config-loader.mjs`, `qvac-runtime/magma-qvac-worker.mjs`, `qvac-runtime/worker-dashboard.html`, `site/operator/index.html`, `qvac-runtime/test-uptime-stipend.mjs`, `scripts/qa-regression.ps1`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_verified_uptime_stipend`
- **Criteri di Accettazione (Do & Check):**
  - [x] `UptimeStipendLedger` persistito con `0600` (`.magma-uptime-ledger.json` in `.gitignore`), cap mensile hard-clamped, audit log payout e soglie anti-Sybil (`>= 25 tok/s`, `<= 15s`)
  - [x] Scheduler spot-check automatico ogni 15 min sul Trust Node + API fail-closed `403` (`/operator/stipend`, `/operator/stipend/check-now`, `/operator/stipend/mark-paid`, rate/cap in `/operator/settings`) e payload `stipend` su `auth_ok`/`heartbeat_ack`/`/p2p/heartbeat`
  - [x] Card live *"Ore Verificate & Premio Founding Worker"* sulla Local Gamer Dashboard (`worker-dashboard.html`, EN/IT, `0` `innerHTML`/`0` CDN) e pannello *"💰 Founding Worker Stipend Ledger"* su `site/operator/index.html` con bottone `⚡ Verifica Ora (Spot-Check)` e `✅ Segna Pagato`
  - [x] Suite E2E `qvac-runtime/test-uptime-stipend.mjs` (`7/7 PASS`) integrata in `scripts/qa-regression.ps1` + **QA Gate: 4/4 PASS** (`0 P0, 0 P1, 0 P2`)
- **Esito Post-Rilascio (Act):** **QA Gate: PASS definitivo** (`v0.9.6-verified-stipend` — `47/47` Rust `0` warning, `20/20` Foundry `23,893 B` EIP-170 `0` diff Solidity, `21/21` Node syntax + `10/10` Stipend Hybrid/GPU-Tier/Double-Cap E2E + `8/8` Reverse-WS + `6/6` Cloud Pilot + `5/5` QVAC Grid, `258/258` Console i18n, `0` XSS/`0` CDN/`0` secret).
