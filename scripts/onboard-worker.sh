#!/usr/bin/env bash
# ==============================================================================
# MAGMA (magma.crypto) — Guided Pilot Worker Onboarding (< 3 min) — Linux (KZ-011)
# ==============================================================================
# Steps:
#   1. Auto-Discovery Hardware via nvidia-smi (GPU, VRAM, temp) + AC power -> Class S/M/L
#   2. Non-custodial Tether WDK BIP-39 wallet via qvac-runtime/wdk-keygen.mjs
#      (reuses existing .env.worker without ever overwriting or printing the seed!)
#   3. HITL Policy persistence in gitignored .env.worker (chmod 600)
#   4. Pre-Flight Check against Trust Node (/health & /p2p/peers)
# ==============================================================================
set -euo pipefail

NON_INTERACTIVE="false"
TRUST_NODE_URL="http://127.0.0.1:7700"
MAX_TEMP_C="74"
AUTO_ACCEPT_MIN="30"
UPDATE_CHANNEL="pilot"
ENV_FILE=".env.worker"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --non-interactive)
      NON_INTERACTIVE="true"
      shift
      ;;
    --trust-node-url)
      TRUST_NODE_URL="$2"
      shift 2
      ;;
    --max-temp)
      MAX_TEMP_C="$2"
      shift 2
      ;;
    --auto-accept-min)
      AUTO_ACCEPT_MIN="$2"
      shift 2
      ;;
    --channel)
      UPDATE_CHANNEL="$2"
      shift 2
      ;;
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    -h|--help)
      echo "Usage: $0 [--non-interactive] [--trust-node-url URL] [--max-temp C] [--auto-accept-min MIN] [--channel pilot|beta|stable] [--env-file PATH]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
if [[ "$ENV_FILE" = /* ]]; then
  ENV_PATH="$ENV_FILE"
else
  ENV_PATH="$ROOT/$ENV_FILE"
fi

cd "$ROOT"

echo "============================================================"
echo " MAGMA PILOT WORKER ONBOARDING (< 3 min) — Linux"
echo "============================================================"

# [1/4] Auto-Discovery Hardware
echo ""
echo "[1/4] Auto-Discovery Hardware (nvidia-smi + AC Power)"
GPU_NAME="No NVIDIA GPU detected"
VRAM_FREE=0
VRAM_TOTAL=0
TEMP_C=0
NVIDIA_OK="false"

if command -v nvidia-smi >/dev/null 2>&1; then
  RAW_SMI="$(nvidia-smi --query-gpu=name,memory.free,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null | head -n 1 || true)"
  if [[ -n "$RAW_SMI" ]]; then
    IFS=',' read -r GPU_NAME VRAM_FREE VRAM_TOTAL TEMP_C <<< "$RAW_SMI"
    GPU_NAME="$(echo "$GPU_NAME" | xargs)"
    VRAM_FREE="$(echo "$VRAM_FREE" | xargs)"
    VRAM_TOTAL="$(echo "$VRAM_TOTAL" | xargs)"
    TEMP_C="$(echo "$TEMP_C" | xargs)"
    NVIDIA_OK="true"
  fi
fi

AC_POWER="true"
if compgen -G "/sys/class/power_supply/AC*/online" >/dev/null 2>&1; then
  AC_ONLINE="$(cat /sys/class/power_supply/AC*/online 2>/dev/null | head -n 1 || echo "1")"
  [[ "$AC_ONLINE" == "1" ]] && AC_POWER="true" || AC_POWER="false"
elif compgen -G "/sys/class/power_supply/ADP*/online" >/dev/null 2>&1; then
  AC_ONLINE="$(cat /sys/class/power_supply/ADP*/online 2>/dev/null | head -n 1 || echo "1")"
  [[ "$AC_ONLINE" == "1" ]] && AC_POWER="true" || AC_POWER="false"
fi

if (( VRAM_TOTAL >= 20480 )); then
  HW_CLASS="Class L"
elif (( VRAM_TOTAL >= 6144 )); then
  HW_CLASS="Class M"
elif (( VRAM_TOTAL >= 3072 )); then
  HW_CLASS="Class S"
else
  HW_CLASS="CPU/Unclassified"
fi

echo "  GPU         : $GPU_NAME"
echo "  VRAM        : ${VRAM_FREE} MiB free / ${VRAM_TOTAL} MiB total"
echo "  Temperature : ${TEMP_C} C"
echo "  AC Power    : $AC_POWER"
echo "  Class       : $HW_CLASS"

if [[ "$NON_INTERACTIVE" != "true" ]]; then
  read -r -p "Trust Node URL [$TRUST_NODE_URL]: " IN_URL
  [[ -n "${IN_URL:-}" ]] && TRUST_NODE_URL="$IN_URL"
  read -r -p "HITL Max GPU Start Temperature C [$MAX_TEMP_C]: " IN_TEMP
  [[ -n "${IN_TEMP:-}" ]] && MAX_TEMP_C="$IN_TEMP"
  read -r -p "HITL Auto-Accept Max Duration (min) [$AUTO_ACCEPT_MIN]: " IN_MIN
  [[ -n "${IN_MIN:-}" ]] && AUTO_ACCEPT_MIN="$IN_MIN"
fi

if [[ "$NVIDIA_OK" == "true" ]] && (( TEMP_C > MAX_TEMP_C )); then
  echo "  [WARN] GPU temperature (${TEMP_C} C) exceeds HITL start threshold (${MAX_TEMP_C} C)."
else
  echo "  [OK] Thermal check within HITL limit (<= ${MAX_TEMP_C} C)."
fi

# [2/4] Non-Custodial Tether WDK BIP-39 Wallet
echo ""
echo "[2/4] Wallet Tether WDK BIP-39 (.env.worker)"
WORKER_ADDR=""

if [[ -f "$ENV_PATH" ]] && grep -qE '^MAGMA_WDK_SEED_PHRASE=.+' "$ENV_PATH"; then
  echo "  [OK] Existing wallet seed detected in $ENV_PATH — preserved (never overwritten or printed)."
  if command -v node >/dev/null 2>&1; then
    WORKER_ADDR="$(MAGMA_ENV_TARGET="$ENV_PATH" node --input-type=module - <<'EOF'
import fs from "node:fs";
import { deriveWdkAddresses } from "./qvac-runtime/wdk-wallet.mjs";
const raw = fs.readFileSync(process.env.MAGMA_ENV_TARGET, "utf8");
const m = raw.match(/^MAGMA_WDK_SEED_PHRASE=(.+)$/m);
if (m) {
  const seed = m[1].trim().replace(/^["']|["']$/g, "");
  const addrs = await deriveWdkAddresses(seed, 4);
  console.log(addrs[3] || addrs[0] || "");
}
EOF
)"
  fi
else
  if ! command -v node >/dev/null 2>&1; then
    echo "ERROR: node is required to run qvac-runtime/wdk-keygen.mjs" >&2
    exit 1
  fi
  WORKER_ADDR="$(MAGMA_ENV_TARGET="$ENV_PATH" node --input-type=module - <<'EOF'
import { generateSepoliaEnvFile } from "./qvac-runtime/wdk-keygen.mjs";
const res = await generateSepoliaEnvFile({ targetPath: process.env.MAGMA_ENV_TARGET });
console.log(res.addresses.worker);
EOF
)"
  chmod 600 "$ENV_PATH"
  echo "  [OK] New Tether WDK BIP-39 wallet generated in $ENV_PATH (seed never printed)."
fi

if [[ -n "$WORKER_ADDR" ]]; then
  echo "  Worker Public Address (WDK #3): $WORKER_ADDR"
fi

# [3/4] HITL Policy Persistence
echo ""
echo "[3/4] Saving HITL Policy & Pilot Profile to $ENV_PATH"
upsert_env() {
  local key="$1"
  local val="$2"
  touch "$ENV_PATH"
  if grep -qE "^${key}=" "$ENV_PATH"; then
    local tmp
    tmp="$(mktemp)"
    awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k{$0=k"="v} {print}' "$ENV_PATH" > "$tmp"
    mv "$tmp" "$ENV_PATH"
  else
    printf '%s=%s\n' "$key" "$val" >> "$ENV_PATH"
  fi
}

upsert_env "MAGMA_HITL_MAX_TEMP_C" "$MAX_TEMP_C"
upsert_env "MAGMA_HITL_AUTO_ACCEPT_MIN" "$AUTO_ACCEPT_MIN"
upsert_env "MAGMA_HITL_REQUIRE_AC" "true"
upsert_env "MAGMA_TRUST_NODE_URL" "$TRUST_NODE_URL"
upsert_env "MAGMA_UPDATE_CHANNEL" "$UPDATE_CHANNEL"
upsert_env "MAGMA_WORKER_HARDWARE_CLASS" "\"$HW_CLASS\""
if [[ -n "$WORKER_ADDR" ]]; then
  upsert_env "MAGMA_WORKER_ADDR" "$WORKER_ADDR"
fi
chmod 600 "$ENV_PATH"
echo "  [OK] Saved HITL policy (MaxTemp=${MAX_TEMP_C}C, AutoAccept=${AUTO_ACCEPT_MIN}m, RequireAC=true, Channel=${UPDATE_CHANNEL})."

# [4/4] Pre-Flight Check
echo ""
echo "[4/4] Pre-Flight Check -> $TRUST_NODE_URL"
BASE_URL="${TRUST_NODE_URL%/}"
for EP in /health /p2p/peers; do
  if command -v curl >/dev/null 2>&1; then
    HTTP_CODE="$(curl -sS -m 3 -o /dev/null -w "%{http_code}" "${BASE_URL}${EP}" 2>/dev/null || echo "000")"
    if [[ "$HTTP_CODE" =~ ^2[0-9][0-9]$ ]]; then
      echo "  [ONLINE] ${EP} -> HTTP ${HTTP_CODE}"
    else
      echo "  [OFFLINE] ${EP} unreachable (HTTP ${HTTP_CODE})"
    fi
  else
    echo "  [SKIP] curl not installed; cannot probe ${BASE_URL}${EP}"
  fi
done

echo ""
echo "============================================================"
echo " ONBOARDING COMPLETE — READY TO LAUNCH MAGMA WORKER"
echo "============================================================"
echo "Next command to start your Worker:"
echo "  cargo run --bin magma-worker   (or ./magma-worker from release archive)"
