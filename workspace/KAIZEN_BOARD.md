# KAIZEN BOARD (Miglioramento Continuo Atomico - Ciclo PDCA)

## Template Standard Kaizen Card
- **ID:** KZ-XXX
- **Collegato a Roadmap:** RM-XX
- **Titolo:** [Azione atomica misurabile]
- **Ipotesi PDCA (Plan):** Se facciamo [X], otterremo [Y misurabile] entro [tempo/rilascio].
- **Scope Tecnico:** [Frontend / Backend / Full-Stack] | **Feature Flag:** `ff_nome_flag`
- **Criteri di Accettazione (Do & Check):**
  - [ ] Criterio 1
  - [ ] Test di regressione superato su `QA Agent`
- **Esito Post-Rilascio (Act):** [Da compilare a cura di `Data Analytics Agent`]

---

## IN PROGRESS
*(Nessun task in corso — pronto per RM-03)*

---

## READY FOR DEV

- **ID:** KZ-005
- **Collegato a Roadmap:** RM-03
- **Titolo:** Integrazione Tether WDK SDK per wallet BIP-39 client/worker e firma non-custodial su Testnet
- **Ipotesi PDCA (Plan):** Se integriamo `@tetherto/wdk-wallet-evm` con derivazione BIP-39/BIP-44 (`m/44'/60'/0'/0/0`) per generare/importare wallet non-custodial client e worker, elimineremo la dipendenza da `cast.exe --private-key` per la firma delle transazioni utente raggiungendo il `100%` di compatibilità seed tra Console Node e `magma-ledger` Rust entro `v0.2.0-beta`.
- **Scope Tecnico:** Full-Stack (`qvac-runtime/`, `web/index.html`, `crates/magma-ledger`) | **Feature Flag:** `ff_real_wdk_wallet`
- **Criteri di Accettazione (Do & Check):**
  - [ ] Integrazione `@tetherto/wdk-wallet-evm` protetta da feature flag `ff_real_wdk_wallet` per creazione/importazione mnemonica BIP-39 e derivazione indirizzo `m/44'/60'/0'/0/0`
  - [ ] Verifica incrociata deterministica: la stessa frase BIP-39 genera il medesimo indirizzo EVM sia in Tether WDK (Node) sia in `crates/magma-ledger` (Rust `alloy`)
  - [ ] Firma e broadcast non-custodial di almeno 2 operazioni core (`subscribe` lato client e `claimTask`/`redeemWorkerEarnings` lato worker) su RPC EVM configurato, con seed mai persistito in chiaro nei log o nel repo
  - [ ] Test di regressione (inclusa modalità legacy con flag off su Anvil) superato su `QA Agent`
- **Esito Post-Rilascio (Act):** [Da compilare a cura di `Data Analytics Agent`]

- **ID:** KZ-006
- **Collegato a Roadmap:** RM-03
- **Titolo:** Deploy contratti `MagmaComputeEscrow` + `MockUSDT` su Testnet pubblica (Sepolia) con verifica Explorer
- **Ipotesi PDCA (Plan):** Se effettuiamo il deploy riproducibile di `MagmaComputeEscrow.sol` e `MockUSDT.sol` su Sepolia con sorgenti verificate su Etherscan/Blockscout e profili registrati nella CM Matrix, consentiremo a worker e tester esterni di validare almeno 1 ciclo completo di cottimo/settlement su blockchain pubblica entro `v0.2.0-beta`.
- **Scope Tecnico:** Smart Contracts / DevOps (`contracts/script/`, `foundry.toml`, `workspace/CLIENT_CONFIG_MATRIX.yaml`) | **Feature Flag:** `ff_sepolia_testnet_settlement`
- **Criteri di Accettazione (Do & Check):**
  - [ ] Hardening `MagmaComputeEscrow.sol`: adozione wrapper `SafeERC20` low-level (compatibile con Tether USDt Mainnet non-standard senza return `bool`), guardia temporale on-chain su `settleEpochBreakage()` e verifica governance
  - [ ] Script Foundry dedicato (es. `contracts/script/DeployTestnetMagma.s.sol`) parametrizza Chain ID, RPC e deployer esclusivamente via `.env` (zero chiavi nel sorgente)
  - [ ] `MockUSDT` e `MagmaComputeEscrow` deployati su Sepolia con codice sorgente verificato pubblicamente (link Etherscan o Blockscout documentato) e Trust Network iniziale bootstrap configurato
  - [ ] Indirizzi contratti e profilo `sepolia-alpha` registrati con `ff_sepolia_testnet_settlement` (coordinato con `Configuration Management Agent`)
  - [ ] Eseguita e tracciata almeno 1 transazione end-to-end verificata su Sepolia (`subscribe` -> `dispatchSubscriptionTask` -> `claimTask` -> `submitResult` -> `verifyAndSettleProRata`) + test di regressione Forge (`6/6`) e Rust (`19/19`) superati su `QA Agent`
- **Esito Post-Rilascio (Act):** [Da compilare a cura di `Data Analytics Agent`]

---

## DONE & VERIFIED

- **ID:** KZ-001
- **Collegato a Roadmap:** RM-01
- **Titolo:** Baseline Audit architetturale, strategico e CMDB dell'MVP `v0.1.0-mvp`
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
- **Ipotesi PDCA (Plan):** Se rimuoviamo l'oggetto `DEV` con le 5 private key hardcoded da `qvac-runtime/magma-console-server.mjs` spostando RPC, indirizzi contratti e chiavi in variabili d'ambiente/`.env` non tracciato, porteremo a `0` i segreti esposti nel codice sorgente e abiliteremo lo switch sicuro Anvil/Testnet entro il rilascio `v0.1.1`.
- **Scope Tecnico:** Backend / Security (`qvac-runtime/magma-console-server.mjs`, `.env.example`, `scripts/start-magma.ps1`) | **Feature Flag:** `ff_externalized_env_secrets`
- **Criteri di Accettazione (Do & Check):**
  - [x] Nessuna private key hardcoded (`0xac09...`, `0x59c6...`, `0x5de4...`, `0x7c85...`, `0x47e1...`) presente in `qvac-runtime/magma-console-server.mjs` (verificato con grep/secret scan = `0` match)
  - [x] Creato `.env.example` documentato con tutte le variabili richieste (`MAGMA_RPC_URL`, `MAGMA_USDT_ADDR`, `MAGMA_ESCROW_ADDR`, indirizzi/chiavi di ruolo per ambiente dev) e aggiunto `.env` a `.gitignore`
  - [x] Metering CU autoritativo lato server in `magma-console-server.mjs` (non più fidandosi di `consumed_cu` inviato dal browser in `POST /session/close`) + pin esatto di `@qvac/sdk` (`0.24.0`) e `@qvac/cli` (`0.19.0`) in `qvac-runtime/package.json`
  - [x] Validazione fail-fast all'avvio del server: se mancano variabili critiche (`MAGMA_RPC_URL`, `MAGMA_ESCROW_ADDR`, `MAGMA_USDT_ADDR` o signer richiesto), il processo termina con errore esplicito senza stampare segreti nei log
  - [x] Compatibilità retroattiva mantenuta con lo script locale di avvio (`scripts/start-magma.ps1`) e test di regressione superato su `QA Agent`
- **Esito Post-Rilascio (Act):** **QA Gate: PASS** (`v0.1.1` — `19/19 Rust`, `6/6 Foundry`, `3/3 Node`, `0 hardcoded secrets`, `114/114 i18n`).
