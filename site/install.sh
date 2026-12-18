#!/usr/bin/env bash
# Magma GPU Worker — 1-Click Zero-Port Linux / WSL2 Installer (KZ-025)
# Usage:
#   curl -sSL https://magmafoundry.org/install.sh | bash
# Or with an invite code:
#   curl -sSL https://magmafoundry.org/install.sh | MAGMA_WORKER_INVITE_CODE="magma_inv_..." bash

set -euo pipefail

TRUST_NODE="${MAGMA_TRUST_NODE_URL:-https://eu.magmafoundry.org}"
DEFAULT_MODEL="${MAGMA_DEFAULT_MODEL:-GEMMA4_4B_MULTIMODAL_Q4_K_M}"
MAX_TEMP_C="${MAGMA_MAX_TEMP_C:-74}"
INVITE_CODE="${MAGMA_WORKER_INVITE_CODE:-}"
BASE_DIR="${HOME}/.magma-worker"
APP_DIR="${BASE_DIR}/magma"

echo "=================================================================="
echo "  MAGMA GPU WORKER — 1-Click Linux/WSL2 Setup (v0.9.3 NAT-Zero)"
echo "  https://magmafoundry.org | Apache-2.0 Open Source"
echo "=================================================================="

if command -v nvidia-smi >/dev/null 2>&1; then
  echo "[OK] Detected GPU: $(nvidia-smi --query-gpu=name,memory.total,temperature.gpu --format=csv,noheader | head -n 1)"
else
  echo "[WARN] nvidia-smi not found. Install NVIDIA CUDA drivers before serving jobs."
fi

mkdir -p "${BASE_DIR}"

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 22 ]; then
  echo "[1/4] Downloading portable Node.js v22.23.5 (x64)..."
  NODE_TAR="${BASE_DIR}/node22.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v22.23.5/node-v22.23.5-linux-x64.tar.xz" -o "${NODE_TAR}"
  tar -xJf "${NODE_TAR}" -C "${BASE_DIR}"
  rm -f "${NODE_TAR}"
  export PATH="${BASE_DIR}/node-v22.23.5-linux-x64/bin:${PATH}"
fi
NODE_BIN="$(command -v node)"
NPM_BIN="$(command -v npm)"

echo "[2/4] Downloading Magma Worker source..."
if [ -f "${APP_DIR}/.env.worker" ]; then
  cp "${APP_DIR}/.env.worker" "${BASE_DIR}/.env.worker.bak"
fi
rm -rf "${APP_DIR}" "${BASE_DIR}/magma-main"
curl -fsSL "https://github.com/MarcoCerux/magma/archive/refs/heads/main.tar.gz" | tar -xz -C "${BASE_DIR}"
mv "${BASE_DIR}/magma-main" "${APP_DIR}"
if [ -f "${BASE_DIR}/.env.worker.bak" ]; then
  mv "${BASE_DIR}/.env.worker.bak" "${APP_DIR}/.env.worker"
fi

echo "[3/4] Installing Tether QVAC + WDK worker runtime..."
(cd "${APP_DIR}/qvac-runtime" && "${NPM_BIN}" ci --no-audit --no-fund)

ENV_FILE="${APP_DIR}/.env.worker"
if [ ! -f "${ENV_FILE}" ]; then
  cat << EOF > "${ENV_FILE}"
MAGMA_TRUST_NODE_URL=${TRUST_NODE}
MAGMA_WORKER_TRANSPORT=reverse-ws
MAGMA_WORKER_BIND=127.0.0.1
MAGMA_WORKER_PORT=7810
MAGMA_DEFAULT_MODEL=${DEFAULT_MODEL}
MAGMA_MAX_TEMP_C=${MAX_TEMP_C}
MAGMA_GAMING_AUTO_PAUSE=true
MAGMA_PREVENT_SLEEP=false
EOF
  if [ -n "${INVITE_CODE}" ]; then
    if [[ "${INVITE_CODE}" == magma_inv_* ]]; then
      echo "MAGMA_WORKER_INVITE_CODE=${INVITE_CODE}" >> "${ENV_FILE}"
    else
      echo "MAGMA_WORKER_JOIN_TOKEN=${INVITE_CODE}" >> "${ENV_FILE}"
    fi
  fi
  chmod 600 "${ENV_FILE}"
fi

START_SCRIPT="${BASE_DIR}/start-magma-worker.sh"
cat << EOF > "${START_SCRIPT}"
#!/usr/bin/env bash
export PATH="$(dirname "${NODE_BIN}"):\${PATH}"
export MAGMA_WORKER_ENV_PATH="${ENV_FILE}"
export MAGMA_DEFER_MODEL_PRELOAD=true
exec "${NODE_BIN}" "${APP_DIR}/qvac-runtime/magma-qvac-worker.mjs"
EOF
chmod +x "${START_SCRIPT}"

echo "[4/4] Ready! Open Gamer Dashboard at http://127.0.0.1:7810"
echo "      Re-launch anytime with: ${START_SCRIPT}"
exec "${START_SCRIPT}"
