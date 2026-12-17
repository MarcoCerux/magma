#!/usr/bin/env bash
# ==============================================================================
# MAGMA (magma.crypto) — Vast.ai GPU Worker / All-in-One Entrypoint (KZ-024)
# ==============================================================================
# Modes:
#   MAGMA_VAST_MODE=worker     -> launches qvac-runtime/magma-qvac-worker.mjs
#                                 (heartbeats + inference towards Hetzner Trust Node)
#   MAGMA_VAST_MODE=all-in-one -> launches qvac-runtime/magma-console-server.mjs
#                                 (single-node Trust Node + local QVAC GPU)
#
# Security: NEVER prints seed phrases, private keys, or bearer tokens.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${APP_ROOT}"

MODE="${MAGMA_VAST_MODE:-worker}"

echo "=================================================================="
echo "  MAGMA CLOUD PILOT — Vast.ai GPU Entrypoint (mode: ${MODE})"
echo "=================================================================="

# 1. Verify NVIDIA GPU telemetry via nvidia-smi (never prints secrets)
if command -v nvidia-smi >/dev/null 2>&1; then
  GPU_LINE="$(nvidia-smi --query-gpu=name,memory.total,memory.free,temperature.gpu,driver_version --format=csv,noheader,nounits 2>/dev/null | head -n 1 || true)"
  if [[ -n "${GPU_LINE}" ]]; then
    echo "  [GPU] Detected: ${GPU_LINE}"
  else
    echo "  [GPU] WARN: nvidia-smi returned empty output." >&2
    if [[ "${MAGMA_ALLOW_NO_GPU:-false}" != "true" ]]; then
      echo "  [FATAL] No NVIDIA GPU accessible. Set MAGMA_ALLOW_NO_GPU=true only for dry tests." >&2
      exit 1
    fi
  fi
else
  echo "  [GPU] WARN: nvidia-smi not found on PATH." >&2
  if [[ "${MAGMA_ALLOW_NO_GPU:-false}" != "true" ]]; then
    echo "  [FATAL] nvidia-smi is required on Vast.ai GPU nodes." >&2
    exit 1
  fi
fi

# Helper: fail-fast check without ever echoing secret values
require_env() {
  local var_name="$1"
  if [[ -z "${!var_name:-}" ]]; then
    echo "  [FATAL] Missing required environment variable: ${var_name}" >&2
    exit 1
  fi
}

# 2. Mode-specific fail-fast validation & launch
case "${MODE}" in
  worker)
    require_env "MAGMA_TRUST_NODE_URL"
    require_env "MAGMA_WORKER_JOIN_TOKEN"
    if [[ -z "${MAGMA_WDK_SEED_PHRASE:-}" && -z "${MAGMA_WORKER_PK:-}" ]]; then
      echo "  [FATAL] Missing worker signer: set MAGMA_WDK_SEED_PHRASE (recommended) or MAGMA_WORKER_PK." >&2
      exit 1
    fi

    WORKER_SCRIPT="${APP_ROOT}/qvac-runtime/magma-qvac-worker.mjs"
    if [[ ! -f "${WORKER_SCRIPT}" ]]; then
      echo "  [FATAL] Worker runtime script not found: ${WORKER_SCRIPT}" >&2
      exit 1
    fi

    export MAGMA_WORKER_HOST="${MAGMA_WORKER_HOST:-0.0.0.0}"
    export MAGMA_WORKER_PORT="${MAGMA_WORKER_PORT:-7810}"

    echo "  [CFG] Trust Node URL : ${MAGMA_TRUST_NODE_URL}"
    echo "  [CFG] Worker Bind    : ${MAGMA_WORKER_HOST}:${MAGMA_WORKER_PORT}"
    echo "  [CFG] Public URL     : ${MAGMA_WORKER_PUBLIC_URL:-<auto/direct>}"
    echo "  [CFG] Join Token     : [CONFIGURED — REDACTED]"
    echo "  [CFG] Signer Key     : [CONFIGURED — REDACTED]"
    echo "=================================================================="

    exec node "${WORKER_SCRIPT}"
    ;;

  all-in-one)
    require_env "MAGMA_RPC_URL"
    require_env "MAGMA_USDT_ADDR"
    require_env "MAGMA_ESCROW_ADDR"
    require_env "MAGMA_WDK_SEED_PHRASE"

    CONSOLE_SCRIPT="${APP_ROOT}/qvac-runtime/magma-console-server.mjs"
    if [[ ! -f "${CONSOLE_SCRIPT}" ]]; then
      echo "  [FATAL] Console server script not found: ${CONSOLE_SCRIPT}" >&2
      exit 1
    fi

    export MAGMA_NO_LOCAL_GPU="false"
    export MAGMA_PUBLIC_DEMO_MODE="${MAGMA_PUBLIC_DEMO_MODE:-true}"
    export MAGMA_CONSOLE_HOST="${MAGMA_CONSOLE_HOST:-0.0.0.0}"
    export MAGMA_CONSOLE_PORT="${MAGMA_CONSOLE_PORT:-7710}"

    echo "  [CFG] Profile        : ${MAGMA_CLIENT_PROFILE:-arbitrum-sepolia-eoa}"
    echo "  [CFG] Console Bind   : ${MAGMA_CONSOLE_HOST}:${MAGMA_CONSOLE_PORT}"
    echo "  [CFG] Public Demo    : ${MAGMA_PUBLIC_DEMO_MODE}"
    echo "  [CFG] WDK Seed       : [CONFIGURED — REDACTED]"
    echo "=================================================================="

    exec node "${CONSOLE_SCRIPT}"
    ;;

  *)
    echo "  [FATAL] Unsupported MAGMA_VAST_MODE='${MODE}'. Allowed: 'worker', 'all-in-one'." >&2
    exit 1
    ;;
esac
