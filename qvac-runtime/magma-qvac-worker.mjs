/**
 * Magma Standalone GPU Worker Daemon (KZ-024 Cloud Pilot + KZ-025 NAT-Zero Gamer Join)
 *
 * Designed for:
 *  1. Home / Gaming PCs (Windows 10/11 & Linux behind NAT router — ZERO open ports!)
 *     via outbound-only `reverse-ws` WebSocket (`wss://.../p2p/worker-stream`) + One-Time
 *     Invite Code (`EIP-191` per-worker identity) + Built-In Local Gamer Dashboard
 *     (`http://127.0.0.1:7810`) + Auto-Pause Gaming (0 FPS loss) + AC Wake-Lock.
 *  2. Cloud / Vast.ai / Bare-Metal GPU Servers via `direct-http` (`POST /infer/stream`).
 *
 * NEVER logs seed phrases, private keys, invite codes, or worker join tokens.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HDNodeWallet, Wallet } from 'ethers';

import {
  loadDotEnv,
  resolveEnvFilePath,
  timingSafeTokenEqual,
} from './config-loader.mjs';
import {
  canonicalHeartbeatMessage,
  signWorkerHeartbeat,
} from './p2p-mesh.mjs';
import {
  probeQvacGridModels,
  resolveGridModelName,
  streamQvacGridCompletion,
} from './qvac-grid-adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DASHBOARD_HTML_PATH = path.join(__dirname, 'worker-dashboard.html');

export const WORKER_MODEL_SPECS = Object.freeze([
  { id: 'GEMMA4_4B_MULTIMODAL_Q4_K_M', cls: 'LaptopGpu', vram: 3200, supportsThinking: false },
  { id: 'HEALTHCARE_4B_MEDICAL_Q4_K_M', cls: 'LaptopGpu', vram: 3200, supportsThinking: false },
  { id: 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M', cls: 'LaptopGpu', vram: 3000, supportsThinking: false },
  { id: 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M', cls: 'EdgeFast', vram: 800, supportsThinking: false },
  { id: 'QWEN3_5_9B_MULTIMODAL_Q4_K_M', cls: 'LaptopGpu', vram: 6000, supportsThinking: true },
  { id: 'QWEN3_8B_INST_Q4_K_M', cls: 'LaptopGpu', vram: 5200, supportsThinking: true },
  { id: 'QWEN3_4B_INST_Q4_K_M', cls: 'LaptopGpu', vram: 2800, supportsThinking: true },
  { id: 'QWEN3_600M_INST_Q4', cls: 'EdgeFast', vram: 900, supportsThinking: true },
  // Enterprise Class L / XL tiers (Tether QVAC Grid H100 / B300 — +15% VRAM Anti-Downgrade enforced)
  { id: 'GEMMA4_31B_MULTIMODAL_Q4_K_M', cls: 'Workstation', vram: 22000, supportsThinking: false },
  { id: 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL', cls: 'Workstation', vram: 20000, supportsThinking: true },
  { id: 'QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD', cls: 'ClusterXL', vram: 110000, supportsThinking: true },
]);

const CLASS_RANK = Object.freeze({ None: 0, EdgeFast: 1, LaptopGpu: 2, Workstation: 3, ClusterXL: 4 });

export function computeEligibleModelsForVram(vramTotalMib, vramFreeMib, tempC, maxTempC = 78) {
  if (Number(tempC) > Number(maxTempC)) {
    return { eligible: [], maxClass: 'None' };
  }
  const effectiveVram = Math.max(Number(vramFreeMib || 0), Math.max(0, Number(vramTotalMib || 0) - 1200));
  const eligible = [];
  let maxClass = 'None';
  for (const spec of WORKER_MODEL_SPECS) {
    if (effectiveVram >= Math.ceil(spec.vram * 1.15)) {
      eligible.push(spec.id);
      if ((CLASS_RANK[spec.cls] || 0) > (CLASS_RANK[maxClass] || 0)) {
        maxClass = spec.cls;
      }
    }
  }
  return { eligible, maxClass };
}

/**
 * Pure helper for Gaming Auto-Pause state transitions (unit-testable).
 * Pauses when idle (`activeJobs === 0`) and external GPU utilization >= `pauseThresholdPct`.
 * Resumes only after GPU stays below `resumeThresholdPct` for `cooldownSecs`.
 */
export function evaluateGamingAutoPause({
  enabled = true,
  activeJobs = 0,
  utilizationPct = 0,
  wasGamingPaused = false,
  lowUtilSinceMs = 0,
  nowMs = Date.now(),
  pauseThresholdPct = 35,
  resumeThresholdPct = 20,
  cooldownMs = 30000,
} = {}) {
  if (!enabled) {
    return { gamingPaused: false, lowUtilSinceMs: 0 };
  }
  if (activeJobs > 0) {
    return { gamingPaused: false, lowUtilSinceMs: 0 };
  }
  const util = Number(utilizationPct || 0);
  if (!wasGamingPaused) {
    if (util >= pauseThresholdPct) {
      return { gamingPaused: true, lowUtilSinceMs: 0 };
    }
    return { gamingPaused: false, lowUtilSinceMs: 0 };
  }
  if (util <= resumeThresholdPct) {
    const start = lowUtilSinceMs > 0 ? lowUtilSinceMs : nowMs;
    if (nowMs - start >= cooldownMs) {
      return { gamingPaused: false, lowUtilSinceMs: 0 };
    }
    return { gamingPaused: true, lowUtilSinceMs: start };
  }
  return { gamingPaused: true, lowUtilSinceMs: 0 };
}

export function readLiveGpuTelemetry(maxTempC = 78) {
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', timeout: 4000 }
    ).trim();
    const firstLine = out.split('\n')[0] || '';
    const [gpu, total, free, temp, util] = firstLine.split(',').map((s) => s.trim());
    const vramTotal = Number(total || 0);
    const vramFree = Number(free || 0);
    const tempC = Number(temp || 0);
    const gpuUtil = Number(util || 0);
    const { eligible, maxClass } = computeEligibleModelsForVram(vramTotal, vramFree, tempC, maxTempC);
    return {
      ok: true,
      gpu: gpu || 'NVIDIA GPU',
      vram_total_mib: vramTotal,
      vram_free_mib: vramFree,
      temp_c: tempC,
      utilization_pct: gpuUtil,
      max_class: maxClass,
      eligible_models: eligible,
      thermal_ok: tempC <= maxTempC,
    };
  } catch {
    return {
      ok: false,
      gpu: 'NVIDIA GPU (nvidia-smi unavailable)',
      vram_total_mib: 0,
      vram_free_mib: 0,
      temp_c: 0,
      utilization_pct: 0,
      max_class: 'None',
      eligible_models: [],
      thermal_ok: true,
    };
  }
}

function isLoopbackReq(req) {
  const ip = String(req?.socket?.remoteAddress || '').trim();
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.write(body);
  res.end();
}

function persistWorkerEnvFile(envPath, kvMap) {
  const lines = [];
  for (const [key, val] of Object.entries(kvMap)) {
    if (val === undefined || val === null) continue;
    const str = String(val).replace(/[\r\n]/g, ' ').trim();
    if (!str) continue;
    const needsQuotes = /\s/.test(str);
    lines.push(needsQuotes ? `${key}="${str.replace(/"/g, '')}"` : `${key}=${str}`);
  }
  const dir = path.dirname(envPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(envPath, lines.join('\n') + '\n', { mode: 0o600 });
}

function resolveWorkerIdentity(env = process.env, envPath = '') {
  let seedPhrase = String(env.MAGMA_WDK_SEED_PHRASE || '').trim();
  const privateKey = String(env.MAGMA_WORKER_PRIVATE_KEY || env.MAGMA_WORKER_PK || '').trim();
  const hdIndex = Math.max(0, Math.floor(Number(env.MAGMA_WORKER_HD_INDEX ?? 3)));

  if (!seedPhrase && !privateKey && env.MAGMA_WORKER_AUTO_KEYGEN !== 'false') {
    const generated = Wallet.createRandom();
    seedPhrase = generated.mnemonic.phrase;
    env.MAGMA_WDK_SEED_PHRASE = seedPhrase;
    if (envPath) {
      try {
        const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
        if (!existing.includes('MAGMA_WDK_SEED_PHRASE=')) {
          fs.appendFileSync(envPath, `\nMAGMA_WDK_SEED_PHRASE="${seedPhrase}"\n`, { mode: 0o600 });
        }
      } catch {}
    }
    console.log('[MAGMA-WORKER] Generated new local non-custodial Tether WDK BIP-39 identity (stored locally only).');
  }

  if (seedPhrase) {
    const wallet = HDNodeWallet.fromPhrase(seedPhrase, undefined, `m/44'/60'/0'/0/${hdIndex}`);
    return {
      mode: 'wdk-bip39',
      address: wallet.address,
      hasSeed: true,
      getSeedPhrase: () => seedPhrase,
      signHeartbeat: async (payload) => {
        const signed = await signWorkerHeartbeat({ seedPhrase, index: hdIndex, payload });
        return { payload: signed.payload, signature: signed.signature };
      },
    };
  }

  if (privateKey) {
    const normalizedPk = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
    const wallet = new Wallet(normalizedPk);
    return {
      mode: 'private-key',
      address: wallet.address,
      hasSeed: false,
      getSeedPhrase: () => '',
      signHeartbeat: async (payload) => {
        const finalPayload = {
          ...payload,
          worker: payload.worker || wallet.address,
          transport_mode: String(payload.transport_mode || 'direct-http').trim().toLowerCase(),
        };
        const signature = await wallet.signMessage(canonicalHeartbeatMessage(finalPayload));
        return { payload: finalPayload, signature };
      },
    };
  }

  throw new Error(
    'Missing worker signing credentials: set MAGMA_WDK_SEED_PHRASE or MAGMA_WORKER_PRIVATE_KEY in environment.'
  );
}

/**
 * Windows AC-only wake-lock pulse: prevents idle standby while actively serving on AC power
 * (never blocks screen saver and never drains laptop battery).
 */
function pulseWindowsAcWakeLock() {
  if (process.platform !== 'win32') return;
  const script =
    'try { ' +
    '$b = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue; ' +
    '$onAc = (-not $b) -or ($b.BatteryStatus -eq 2); ' +
    'if ($onAc) { ' +
    'Add-Type -TypeDefinition "using System.Runtime.InteropServices; public class MWL { [DllImport(\\"kernel32.dll\\")] public static extern uint SetThreadExecutionState(uint esFlags); }"; ' +
    '[MWL]::SetThreadExecutionState(0x00000001) | Out-Null ' +
    '} } catch {}';
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 4000 }, () => {});
}

export function buildReverseWsUrl(trustNodeUrl) {
  const base = String(trustNodeUrl || 'http://127.0.0.1:7710').trim().replace(/\/+$/, '');
  const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/p2p/worker-stream`;
}

async function startWorkerDaemon() {
  const workerEnvPath = path.resolve(
    process.env.MAGMA_WORKER_ENV_PATH || path.join(ROOT, '.env.worker')
  );
  if (fs.existsSync(workerEnvPath)) {
    loadDotEnv(workerEnvPath);
  }
  loadDotEnv(resolveEnvFilePath(ROOT, process.env));

  let trustNodeUrl = String(process.env.MAGMA_TRUST_NODE_URL || 'https://eu.magmafoundry.org').trim().replace(/\/+$/, '');
  const WORKER_PORT = Number(process.env.MAGMA_WORKER_PORT || 7810);
  const explicitEndpoint = String(
    process.env.MAGMA_WORKER_PUBLIC_ENDPOINT || process.env.MAGMA_WORKER_PUBLIC_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  const explicitTransport = String(process.env.MAGMA_WORKER_TRANSPORT || process.env.MAGMA_P2P_TRANSPORT || '')
    .trim()
    .toLowerCase();
  const TRANSPORT_MODE =
    explicitTransport === 'reverse-ws' || (!explicitTransport && !explicitEndpoint)
      ? 'reverse-ws'
      : 'direct-http';

  const WORKER_BIND =
    String(
      process.env.MAGMA_WORKER_BIND ||
        process.env.MAGMA_WORKER_HOST ||
        (TRANSPORT_MODE === 'reverse-ws' ? '127.0.0.1' : '0.0.0.0')
    ).trim() || '127.0.0.1';
  const PUBLIC_ENDPOINT =
    TRANSPORT_MODE === 'reverse-ws'
      ? ''
      : explicitEndpoint || `http://127.0.0.1:${WORKER_PORT}`;

  let joinToken = String(process.env.MAGMA_WORKER_JOIN_TOKEN || '').trim();
  let inviteCode = String(process.env.MAGMA_WORKER_INVITE_CODE || '').trim();
  let defaultModel = String(process.env.MAGMA_DEFAULT_MODEL || 'GEMMA4_4B_MULTIMODAL_Q4_K_M').trim();
  let maxTempC = Number(process.env.MAGMA_MAX_TEMP_C || process.env.MAGMA_HITL_MAX_TEMP_C || (TRANSPORT_MODE === 'reverse-ws' ? 74 : 78));
  let gamingAutoPause = String(
    process.env.MAGMA_GAMING_AUTO_PAUSE ?? (TRANSPORT_MODE === 'reverse-ws' ? 'true' : 'false')
  ).toLowerCase() !== 'false';
  let preventSleep = String(
    process.env.MAGMA_PREVENT_SLEEP ?? (TRANSPORT_MODE === 'reverse-ws' ? 'true' : 'false')
  ).toLowerCase() !== 'false';

  const INFERENCE_BACKEND = String(process.env.MAGMA_INFERENCE_BACKEND || 'qvac-sdk').trim().toLowerCase() === 'qvac-grid'
    ? 'qvac-grid'
    : 'qvac-sdk';
  const QVAC_GRID_URL = String(process.env.MAGMA_QVAC_GRID_URL || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '');
  const QVAC_GRID_API_KEY = String(process.env.MAGMA_QVAC_GRID_API_KEY || '').trim();
  const QVAC_GRID_MODEL_MAP = String(process.env.MAGMA_QVAC_GRID_MODEL_MAP || '').trim();
  const QVAC_GRID_MODEL_OVERRIDE = String(process.env.MAGMA_QVAC_GRID_MODEL_OVERRIDE || '').trim();

  const HEARTBEAT_INTERVAL_MS = Math.max(2000, Number(process.env.MAGMA_HEARTBEAT_INTERVAL_MS || 5000));
  const MAX_CONCURRENT_JOBS = Math.max(1, Math.floor(Number(process.env.MAGMA_WORKER_MAX_CONCURRENT || 1)));

  const identity = resolveWorkerIdentity(process.env, workerEnvPath);
  const initialTel = readLiveGpuTelemetry(maxTempC);
  const HARDWARE_FP = crypto
    .createHash('sha256')
    .update(`${os.hostname()}|${initialTel.gpu}|${initialTel.vram_total_mib}|${identity.address.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);

  let qvacSdk = null;
  const presetMap = {};
  let loadedModelId = null;
  let loadedModelKey = null;
  let activeJobs = 0;
  let jobsServed = 0;
  let lastTokPerSec = 45.0;
  let heartbeatNonce = Math.floor(Date.now() / 1000);
  let heartbeatInFlight = false;
  let modelSwitchPromise = Promise.resolve();

  let manualPaused = false;
  let gamingPaused = false;
  let gamingLowUtilSinceMs = 0;
  let connectionState = 'starting';
  let lastError = '';
  let pairingCode = '';
  let pairingExpiresAtSecs = 0;
  let stipendSummary = null;

  let reverseWs = null;
  let reverseAuthed = false;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let isShuttingDown = false;

  function sanitizeErr(msg) {
    let out = String(msg || '');
    const seed = identity.getSeedPhrase();
    if (seed) out = out.split(seed).join('[REDACTED_MNEMONIC]');
    if (process.env.MAGMA_WORKER_PRIVATE_KEY) {
      out = out.split(process.env.MAGMA_WORKER_PRIVATE_KEY).join('[REDACTED_PK]');
    }
    if (joinToken) out = out.split(joinToken).join('[REDACTED_JOIN_TOKEN]');
    if (inviteCode) out = out.split(inviteCode).join('[REDACTED_INVITE]');
    if (QVAC_GRID_API_KEY) out = out.split(QVAC_GRID_API_KEY).join('[REDACTED_GRID_KEY]');
    return out.replace(/0x[0-9a-fA-F]{64}/g, '0x[REDACTED]');
  }

  async function ensureQvacLoaded() {
    if (qvacSdk) return qvacSdk;
    qvacSdk = await import('@qvac/sdk');
    for (const spec of WORKER_MODEL_SPECS) {
      if (qvacSdk[spec.id]) presetMap[spec.id] = qvacSdk[spec.id];
    }
    return qvacSdk;
  }

  async function ensureModelReady(targetKey) {
    const sdk = await ensureQvacLoaded();
    const preset = presetMap[targetKey];
    if (!preset) {
      const err = new Error(`Model '${targetKey}' is not a supported @qvac/sdk preset on this worker.`);
      err.httpStatus = 503;
      throw err;
    }

    if (loadedModelKey === targetKey && loadedModelId) {
      return loadedModelId;
    }

    const runSwitch = modelSwitchPromise.then(async () => {
      if (loadedModelKey === targetKey && loadedModelId) {
        return loadedModelId;
      }
      if (loadedModelId) {
        console.log(`[MAGMA-WORKER] Unloading previous model (${loadedModelKey})...`);
        try {
          await sdk.unloadModel({ modelId: loadedModelId, clearStorage: false });
        } catch {}
        loadedModelId = null;
        loadedModelKey = null;
      }
      console.log(`[MAGMA-WORKER] Loading ${targetKey} via Tether @qvac/sdk...`);
      let lastBucket = -1;
      loadedModelId = await sdk.loadModel({
        modelSrc: preset,
        modelConfig: { ctx_size: 4096 },
        onProgress: (p) => {
          if (p && typeof p.percentage === 'number') {
            const bucket = Math.floor(p.percentage / 10) * 10;
            if (bucket !== lastBucket) {
              lastBucket = bucket;
              console.log(`[MAGMA-WORKER] Download ${targetKey}: ${p.percentage.toFixed(0)}%`);
            }
          }
        },
      });
      loadedModelKey = targetKey;
      console.log(`[MAGMA-WORKER] Model ready in VRAM: ${targetKey}`);
      return loadedModelId;
    });

    modelSwitchPromise = runSwitch.catch(() => {});
    return await runSwitch;
  }

  async function countTokensSafe(text) {
    try {
      if (qvacSdk && loadedModelId) {
        const r = await qvacSdk.calcTokens({ modelId: loadedModelId, text });
        if (typeof r === 'number') return r;
        if (r && typeof r.count === 'number') return r.count;
        if (r && typeof r.tokens === 'number') return r.tokens;
      }
    } catch {}
    return Math.max(1, Math.ceil((text || '').length / 4));
  }

  async function buildSignedHeartbeatPayload() {
    const tel = readLiveGpuTelemetry(maxTempC);
    const gp = evaluateGamingAutoPause({
      enabled: gamingAutoPause,
      activeJobs,
      utilizationPct: tel.utilization_pct,
      wasGamingPaused: gamingPaused,
      lowUtilSinceMs: gamingLowUtilSinceMs,
    });
    const prevGamingPaused = gamingPaused;
    gamingPaused = gp.gamingPaused;
    gamingLowUtilSinceMs = gp.lowUtilSinceMs;
    if (gamingPaused && !prevGamingPaused) {
      console.log(`[MAGMA-WORKER] Gaming Auto-Pause activated (GPU util ${tel.utilization_pct}%).`);
      notifyReverseOffline();
    } else if (!gamingPaused && prevGamingPaused) {
      console.log('[MAGMA-WORKER] Gaming Auto-Pause cleared — resuming GPU availability.');
    }

    heartbeatNonce += 1;
    const nowSecs = Math.floor(Date.now() / 1000);
    const payload = {
      worker: identity.address,
      endpoint: TRANSPORT_MODE === 'reverse-ws' ? `reverse-ws://${identity.address}` : PUBLIC_ENDPOINT,
      gpu: tel.gpu,
      vram_total_mib: tel.vram_total_mib,
      vram_free_mib: tel.vram_free_mib,
      temp_c: tel.temp_c,
      ac_power: true,
      max_class: tel.max_class,
      tok_per_sec: Number(lastTokPerSec.toFixed(1)),
      active_model: loadedModelKey || 'nessuno',
      eligible_models: tel.eligible_models,
      hardware_fingerprint: HARDWARE_FP,
      timestamp_secs: nowSecs,
      nonce: heartbeatNonce,
      active_jobs: activeJobs,
      max_concurrent_jobs: MAX_CONCURRENT_JOBS,
      transport_mode: TRANSPORT_MODE,
      relay_url: process.env.MAGMA_HOLEPUNCH_RELAY_URL || '',
      peer_id: process.env.MAGMA_P2P_PEER_ID || HARDWARE_FP,
      is_local: false,
    };
    const signed = await identity.signHeartbeat(payload);
    return { tel, signed };
  }

  function notifyReverseOffline() {
    if (reverseWs && reverseWs.readyState === 1 && reverseAuthed) {
      try {
        reverseWs.send(JSON.stringify({ type: 'offline' }));
      } catch {}
    }
  }

  async function executeInferenceJob({ targetModelId, system, prompt, maxTokens, emit }) {
    if (manualPaused) {
      const err = new Error('Worker is currently paused by user.');
      err.httpStatus = 503;
      throw err;
    }
    if (gamingPaused) {
      const err = new Error('Worker is temporarily paused (Gaming Auto-Pause active).');
      err.httpStatus = 503;
      throw err;
    }

    const tel = readLiveGpuTelemetry(maxTempC);
    if (!tel.thermal_ok) {
      const err = new Error(`Thermal guard active: GPU temp ${tel.temp_c}°C exceeds MAGMA_MAX_TEMP_C (${maxTempC}°C).`);
      err.httpStatus = 503;
      throw err;
    }

    const spec = WORKER_MODEL_SPECS.find((s) => s.id === targetModelId);
    if (!spec || !tel.eligible_models.includes(targetModelId)) {
      const err = new Error(
        `Anti-Model-Downgrade: model '${targetModelId}' does not fit in worker VRAM (+15% headroom required).`
      );
      err.httpStatus = 503;
      throw err;
    }

    // KZ-027: Tether QVAC Grid enterprise C++ backend (H100 / B300 OpenAI SSE)
    if (INFERENCE_BACKEND === 'qvac-grid') {
      const gridModel = resolveGridModelName(targetModelId, {
        modelMapJson: QVAC_GRID_MODEL_MAP,
        modelOverride: QVAC_GRID_MODEL_OVERRIDE,
      });
      activeJobs += 1;
      try {
        emit({
          type: 'meta',
          worker: identity.address,
          gpu: tel.gpu,
          tempC: tel.temp_c,
          vramFreeMib: tel.vram_free_mib,
          modelId: targetModelId,
          backend: 'qvac-grid',
        });

        const gridRes = await streamQvacGridCompletion({
          gridUrl: QVAC_GRID_URL,
          apiKey: QVAC_GRID_API_KEY,
          modelId: gridModel,
          system,
          prompt,
          maxTokens,
          onDelta: (chunk) => emit({ type: 'delta', content: chunk, text: chunk }),
        });

        if (gridRes.tokPerSec > 0) {
          lastTokPerSec = gridRes.tokPerSec;
        }
        loadedModelKey = targetModelId;
        jobsServed += 1;
        const postTel = readLiveGpuTelemetry(maxTempC);

        emit({
          type: 'done',
          promptTokens: gridRes.promptTokens,
          completionTokens: gridRes.completionTokens,
          tokPerSec: Number((gridRes.tokPerSec || lastTokPerSec).toFixed(1)),
          gpu: postTel.gpu,
          tempC: postTel.temp_c,
          elapsedMs: gridRes.elapsedMs,
          backend: 'qvac-grid',
        });
        return;
      } finally {
        activeJobs = Math.max(0, activeJobs - 1);
      }
    }

    const activeModelHandle = await ensureModelReady(targetModelId);
    const t0 = Date.now();
    activeJobs += 1;

    try {
      emit({
        type: 'meta',
        worker: identity.address,
        gpu: tel.gpu,
        tempC: tel.temp_c,
        vramFreeMib: tel.vram_free_mib,
        modelId: targetModelId,
      });

      const effectivePrompt =
        spec.supportsThinking && !prompt.includes('/think') && !prompt.includes('/no_think')
          ? `${prompt} /no_think`
          : prompt;

      const run = qvacSdk.completion({
        modelId: activeModelHandle,
        history: [
          { role: 'system', content: system },
          { role: 'user', content: effectivePrompt },
        ],
        stream: true,
        captureThinking: false,
        maxTokens,
      });

      let tokPerSec = 0;
      let streamedChars = 0;
      const maxApproxChars = maxTokens * 6;
      for await (const ev of run.events) {
        if (ev.type === 'contentDelta' && ev.text) {
          if (streamedChars < maxApproxChars) {
            emit({ type: 'delta', content: ev.text, text: ev.text });
            streamedChars += ev.text.length;
          }
        } else if (ev.type === 'completionStats' && ev.stats?.tokensPerSecond) {
          tokPerSec = ev.stats.tokensPerSecond;
        }
      }

      const final = await run.final;
      const content = (final?.contentText || final?.raw?.fullText || '').trim();
      const elapsedMs = Date.now() - t0;
      if (!tokPerSec && final?.stats?.tokensPerSecond) {
        tokPerSec = final.stats.tokensPerSecond;
      }
      if (tokPerSec > 0) {
        lastTokPerSec = tokPerSec;
      }

      const promptTokens = await countTokensSafe(`${system}\n${prompt}`);
      const completionTokens = Math.min(maxTokens, await countTokensSafe(content));
      const postTel = readLiveGpuTelemetry(maxTempC);
      jobsServed += 1;

      emit({
        type: 'done',
        promptTokens,
        completionTokens,
        tokPerSec: Number((tokPerSec || lastTokPerSec).toFixed(1)),
        gpu: postTel.gpu,
        tempC: postTel.temp_c,
        elapsedMs,
      });
    } finally {
      activeJobs = Math.max(0, activeJobs - 1);
    }
  }

  function scheduleReverseReconnect() {
    if (isShuttingDown || TRANSPORT_MODE !== 'reverse-ws') return;
    if (reconnectTimer) return;
    reconnectAttempt += 1;
    const delayMs = Math.min(15000, Math.pow(2, Math.min(reconnectAttempt, 4)) * 1000);
    connectionState = 'reconnecting';
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectReverseWs();
    }, delayMs);
  }

  function connectReverseWs() {
    if (isShuttingDown || TRANSPORT_MODE !== 'reverse-ws') return;
    if (reverseWs) {
      try {
        reverseWs.close();
      } catch {}
      reverseWs = null;
    }
    reverseAuthed = false;
    connectionState = 'connecting';

    const wsUrl = buildReverseWsUrl(trustNodeUrl);
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      lastError = sanitizeErr(err?.message || err);
      scheduleReverseReconnect();
      return;
    }
    reverseWs = ws;

    ws.addEventListener('open', async () => {
      if (reverseWs !== ws) return;
      try {
        const { signed } = await buildSignedHeartbeatPayload();
        ws.send(
          JSON.stringify({
            type: 'auth',
            payload: signed.payload,
            signature: signed.signature,
            invite_code: inviteCode || undefined,
            worker_token: joinToken || undefined,
          })
        );
      } catch (err) {
        lastError = sanitizeErr(err?.message || err);
        try {
          ws.close();
        } catch {}
      }
    });

    ws.addEventListener('message', async (event) => {
      if (reverseWs !== ws) return;
      let msg;
      try {
        msg = JSON.parse(String(event.data || ''));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'auth_ok') {
        reverseAuthed = true;
        reconnectAttempt = 0;
        connectionState = 'connected';
        lastError = '';
        pairingCode = '';
        pairingExpiresAtSecs = 0;
        if (msg.stipend && typeof msg.stipend === 'object') {
          stipendSummary = msg.stipend;
        }
        if (msg.invite_redeemed && inviteCode) {
          inviteCode = '';
          console.log('[MAGMA-WORKER] One-time invite code redeemed and bound to local EIP-191 identity!');
        }
        if (msg.operator_approved) {
          console.log('[MAGMA-WORKER] Approved by Trust Network Operator — GPU is now LIVE!');
        }
        console.log(`[MAGMA-WORKER] Connected via outbound reverse-ws -> ${wsUrl}`);
        if (manualPaused || gamingPaused) {
          notifyReverseOffline();
        } else {
          sendSignedHeartbeat();
        }
        return;
      }

      if (msg.type === 'auth_pending') {
        reverseAuthed = false;
        reconnectAttempt = 0;
        connectionState = 'pending_approval';
        lastError = '';
        pairingCode = String(msg.pairing_code || '');
        pairingExpiresAtSecs = Number(msg.expires_at_secs || 0);
        console.log(`[MAGMA-WORKER] Pairing request active: ${pairingCode} (waiting for 1-click Operator approval, valid 1h).`);
        return;
      }

      if (msg.type === 'heartbeat_ack') {
        if (msg.stipend && typeof msg.stipend === 'object') {
          stipendSummary = msg.stipend;
        }
        return;
      }

      if (msg.type === 'auth_error' || msg.type === 'revoked') {
        reverseAuthed = false;
        connectionState = 'auth_error';
        lastError = sanitizeErr(msg.error || 'Worker authorization rejected');
        console.error(`[MAGMA-WORKER] Reverse-WS auth rejected: ${lastError}`);
        return;
      }

      if (msg.type === 'infer_request' && msg.request_id) {
        const requestId = String(msg.request_id);
        const targetModelId = String(msg.model_id || defaultModel).trim();
        const system = String(msg.system || 'You are Magma running locally on Tether QVAC.').trim();
        const prompt = String(msg.prompt || '').trim();
        const maxTokensRaw = Number(msg.max_tokens || 512);
        const maxTokens =
          Number.isFinite(maxTokensRaw) && maxTokensRaw > 0 ? Math.min(2048, Math.floor(maxTokensRaw)) : 512;

        const sendEv = (evObj) => {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'infer_event', request_id: requestId, event: evObj }));
          }
        };

        try {
          await executeInferenceJob({ targetModelId, system, prompt, maxTokens, emit: sendEv });
        } catch (err) {
          sendEv({
            type: 'error',
            httpStatus: Number.isInteger(err?.httpStatus) ? err.httpStatus : 503,
            error: sanitizeErr(err?.message || String(err)),
          });
        }
      }
    });

    ws.addEventListener('close', () => {
      if (reverseWs !== ws) return;
      reverseWs = null;
      reverseAuthed = false;
      if (connectionState !== 'auth_error') {
        scheduleReverseReconnect();
      }
    });

    ws.addEventListener('error', () => {
      if (reverseWs !== ws) return;
      if (!lastError) lastError = `Reverse WebSocket connection failed (${wsUrl})`;
    });
  }

  async function sendSignedHeartbeat() {
    if (heartbeatInFlight) return;
    heartbeatInFlight = true;
    try {
      if (preventSleep && !manualPaused && !gamingPaused) {
        pulseWindowsAcWakeLock();
      }

      if (manualPaused) {
        return;
      }

      const { signed } = await buildSignedHeartbeatPayload();
      if (gamingPaused) {
        return;
      }

      if (TRANSPORT_MODE === 'reverse-ws') {
        if (reverseWs && reverseWs.readyState === 1 && reverseAuthed) {
          reverseWs.send(
            JSON.stringify({
              type: 'heartbeat',
              payload: signed.payload,
              signature: signed.signature,
            })
          );
        }
        return;
      }

      const headers = { 'Content-Type': 'application/json' };
      if (joinToken) {
        headers['X-Magma-Worker-Token'] = joinToken;
      }
      const resp = await fetch(`${trustNodeUrl}/p2p/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ payload: signed.payload, signature: signed.signature }),
      });
      if (resp.ok) {
        connectionState = 'connected';
        lastError = '';
        try {
          const hbResp = await resp.json();
          if (hbResp && hbResp.stipend && typeof hbResp.stipend === 'object') {
            stipendSummary = hbResp.stipend;
          }
        } catch {}
      } else {
        const bodyTxt = await resp.text().catch(() => '');
        lastError = sanitizeErr(bodyTxt.slice(0, 200));
        console.error(`[MAGMA-WORKER] Heartbeat rejected (HTTP ${resp.status}): ${lastError}`);
      }
    } catch (err) {
      lastError = sanitizeErr(err?.message || err);
      console.error(`[MAGMA-WORKER] Heartbeat delivery error: ${lastError}`);
    } finally {
      heartbeatInFlight = false;
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${WORKER_PORT}`);
      const pathname = reqUrl.pathname;

      // Localhost-only Gamer Dashboard & Controls
      if (req.method === 'GET' && (pathname === '/' || pathname === '/dashboard')) {
        if (!isLoopbackReq(req)) {
          return sendJson(res, 403, { ok: false, error: 'Local dashboard is accessible from 127.0.0.1 only.' });
        }
        const html = fs.existsSync(DASHBOARD_HTML_PATH)
          ? fs.readFileSync(DASHBOARD_HTML_PATH, 'utf8')
          : '<h1>Magma GPU Worker</h1>';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }

      if (pathname.startsWith('/local/')) {
        if (!isLoopbackReq(req)) {
          return sendJson(res, 403, { ok: false, error: 'Local worker controls are restricted to 127.0.0.1.' });
        }
        if (req.method === 'GET' && pathname === '/local/status') {
          const tel = readLiveGpuTelemetry(maxTempC);
          return sendJson(res, 200, {
            ok: true,
            worker: identity.address,
            trust_node_url: trustNodeUrl,
            transport_mode: TRANSPORT_MODE,
            inference_backend: INFERENCE_BACKEND,
            connection_state: connectionState,
            last_error: lastError,
            pairing_code: pairingCode,
            pairing_expires_at_secs: pairingExpiresAtSecs,
            manual_paused: manualPaused,
            gaming_paused: gamingPaused,
            gaming_auto_pause: gamingAutoPause,
            prevent_sleep: preventSleep,
            default_model: defaultModel,
            active_model: loadedModelKey || 'none',
            active_jobs: activeJobs,
            jobs_served: jobsServed,
            tok_per_sec: Number(lastTokPerSec.toFixed(1)),
            gpu: tel.gpu,
            vram_total_mib: tel.vram_total_mib,
            vram_free_mib: tel.vram_free_mib,
            temp_c: tel.temp_c,
            utilization_pct: tel.utilization_pct,
            max_temp_c: maxTempC,
            eligible_models: tel.eligible_models,
            stipend: stipendSummary,
          });
        }

        if (req.method === 'POST' && pathname === '/local/toggle') {
          manualPaused = !manualPaused;
          if (manualPaused) {
            notifyReverseOffline();
          } else {
            if (TRANSPORT_MODE === 'reverse-ws' && (!reverseWs || reverseWs.readyState !== 1)) {
              connectReverseWs();
            } else {
              sendSignedHeartbeat();
            }
          }
          return sendJson(res, 200, { ok: true, manual_paused: manualPaused });
        }

        if (req.method === 'POST' && pathname === '/local/config') {
          const body = JSON.parse((await readBody(req)) || '{}');
          if (typeof body.trust_node_url === 'string' && /^https?:\/\//i.test(body.trust_node_url.trim())) {
            trustNodeUrl = body.trust_node_url.trim().replace(/\/+$/, '');
          }
          if (typeof body.default_model === 'string' && WORKER_MODEL_SPECS.some((s) => s.id === body.default_model)) {
            defaultModel = body.default_model;
          }
          if (Number.isFinite(Number(body.max_temp_c))) {
            maxTempC = Math.min(85, Math.max(60, Math.floor(Number(body.max_temp_c))));
          }
          if (typeof body.gaming_auto_pause === 'boolean') gamingAutoPause = body.gaming_auto_pause;
          if (typeof body.prevent_sleep === 'boolean') preventSleep = body.prevent_sleep;

          const incomingCode = typeof body.invite_code === 'string' ? body.invite_code.trim() : '';
          if (incomingCode) {
            if (incomingCode.startsWith('magma_inv_')) {
              inviteCode = incomingCode;
            } else {
              joinToken = incomingCode;
            }
          }

          persistWorkerEnvFile(workerEnvPath, {
            MAGMA_TRUST_NODE_URL: trustNodeUrl,
            MAGMA_WORKER_TRANSPORT: TRANSPORT_MODE,
            MAGMA_WORKER_BIND: WORKER_BIND,
            MAGMA_WORKER_PORT: WORKER_PORT,
            MAGMA_WORKER_PUBLIC_ENDPOINT: PUBLIC_ENDPOINT || undefined,
            MAGMA_WORKER_JOIN_TOKEN: joinToken || undefined,
            MAGMA_DEFAULT_MODEL: defaultModel,
            MAGMA_MAX_TEMP_C: maxTempC,
            MAGMA_GAMING_AUTO_PAUSE: String(gamingAutoPause),
            MAGMA_PREVENT_SLEEP: String(preventSleep),
            MAGMA_WDK_SEED_PHRASE: identity.getSeedPhrase() || undefined,
          });

          lastError = '';
          reconnectAttempt = 0;
          if (TRANSPORT_MODE === 'reverse-ws') {
            connectReverseWs();
          } else {
            sendSignedHeartbeat();
          }
          return sendJson(res, 200, { ok: true, trust_node_url: trustNodeUrl, max_temp_c: maxTempC });
        }

        if (req.method === 'POST' && pathname === '/local/reveal-seed') {
          return sendJson(res, 200, {
            ok: true,
            has_seed: identity.hasSeed,
            seed_phrase: identity.getSeedPhrase(),
            worker: identity.address,
          });
        }

        return sendJson(res, 404, { ok: false, error: 'Not found' });
      }

      if (req.method === 'GET' && pathname === '/health') {
        const tel = readLiveGpuTelemetry(maxTempC);
        return sendJson(res, 200, {
          ok: true,
          worker: identity.address,
          transport_mode: TRANSPORT_MODE,
          inference_backend: INFERENCE_BACKEND,
          endpoint: PUBLIC_ENDPOINT || `reverse-ws://${identity.address}`,
          gpu: tel.gpu,
          vram_total_mib: tel.vram_total_mib,
          vram_free_mib: tel.vram_free_mib,
          temp_c: tel.temp_c,
          max_temp_c: maxTempC,
          thermal_ok: tel.thermal_ok,
          active_model: loadedModelKey || 'none',
          active_jobs: activeJobs,
          max_concurrent_jobs: MAX_CONCURRENT_JOBS,
          eligible_models: tel.eligible_models,
        });
      }

      if (req.method === 'POST' && pathname === '/infer/stream') {
        if (joinToken) {
          const providedToken = req.headers['x-magma-worker-token'];
          if (!timingSafeTokenEqual(providedToken, joinToken)) {
            return sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid X-Magma-Worker-Token' });
          }
        }

        const body = JSON.parse((await readBody(req)) || '{}');
        const targetModelId = String(body.model_id || body.model || defaultModel).trim();
        const system = String(body.system || 'You are Magma running locally on Tether QVAC.').trim();
        const prompt = String(body.prompt || '').trim();
        const maxTokensRaw = Number(body.max_tokens || 512);
        const maxTokens =
          Number.isFinite(maxTokensRaw) && maxTokensRaw > 0 ? Math.min(2048, Math.floor(maxTokensRaw)) : 512;

        if (!prompt) {
          return sendJson(res, 400, { ok: false, error: 'Prompt is required.' });
        }

        let headersStarted = false;
        const emit = (obj) => {
          if (!headersStarted) {
            headersStarted = true;
            res.writeHead(200, {
              'Content-Type': 'application/x-ndjson; charset=utf-8',
              'Cache-Control': 'no-cache',
              Connection: 'keep-alive',
            });
          }
          res.write(JSON.stringify(obj) + '\n');
        };

        await executeInferenceJob({ targetModelId, system, prompt, maxTokens, emit });
        res.end();
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      const safeMsg = sanitizeErr(err?.message || String(err));
      const status = Number.isInteger(err?.httpStatus) ? err.httpStatus : 500;
      console.error('[MAGMA-WORKER] Error:', safeMsg);
      if (!res.headersSent) {
        sendJson(res, status, { ok: false, error: safeMsg });
      } else {
        res.write(JSON.stringify({ type: 'error', error: safeMsg }) + '\n');
        res.end();
      }
    }
  });

  // Pre-load default model (qvac-sdk) or probe QVAC Grid endpoint (qvac-grid)
  const startupTel = readLiveGpuTelemetry(maxTempC);
  if (INFERENCE_BACKEND === 'qvac-grid') {
    const probe = await probeQvacGridModels(QVAC_GRID_URL, { apiKey: QVAC_GRID_API_KEY });
    if (probe.ok) {
      loadedModelKey = defaultModel;
      console.log(`[MAGMA-WORKER] Connected to Tether QVAC Grid (${QVAC_GRID_URL}) — models: ${probe.models.join(', ') || '(auto)'}`);
    } else {
      console.warn(`[MAGMA-WORKER] QVAC Grid probe warning (${QVAC_GRID_URL}): ${sanitizeErr(probe.error)}`);
    }
  } else if (startupTel.eligible_models.includes(defaultModel) && process.env.MAGMA_DEFER_MODEL_PRELOAD !== 'true') {
    try {
      await ensureModelReady(defaultModel);
    } catch (err) {
      console.error(`[MAGMA-WORKER] Deferred default model load (${defaultModel}): ${sanitizeErr(err?.message || err)}`);
    }
  }

  let hbTimer = null;
  async function shutdown() {
    isShuttingDown = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (hbTimer) clearInterval(hbTimer);
    notifyReverseOffline();
    if (reverseWs) {
      try {
        reverseWs.close();
      } catch {}
    }
    server.close();
    if (loadedModelId && qvacSdk) {
      try {
        await qvacSdk.unloadModel({ modelId: loadedModelId, clearStorage: false });
      } catch {}
    }
    if (qvacSdk) {
      try {
        await qvacSdk.close();
      } catch {}
    }
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    console.error('[MAGMA-WORKER] UnhandledRejection caught:', sanitizeErr(reason?.message || String(reason)));
  });

  server.listen(WORKER_PORT, WORKER_BIND, () => {
    console.log('==================================================================');
    console.log(`  MAGMA GPU WORKER ONLINE -> http://${WORKER_BIND}:${WORKER_PORT}`);
    console.log(`  Gamer Dashboard : http://127.0.0.1:${WORKER_PORT}/`);
    console.log(`  Transport Mode  : ${TRANSPORT_MODE}${TRANSPORT_MODE === 'reverse-ws' ? ' (NAT-Zero Outbound)' : ''}`);
    console.log(`  Inference Engine: ${INFERENCE_BACKEND}${INFERENCE_BACKEND === 'qvac-grid' ? ` -> ${QVAC_GRID_URL}` : ' (@qvac/sdk local)'}`);
    console.log(`  Worker Address  : ${identity.address} (${identity.mode})`);
    if (PUBLIC_ENDPOINT) console.log(`  Public Endpoint : ${PUBLIC_ENDPOINT}`);
    console.log(`  Trust Node URL  : ${trustNodeUrl}`);
    console.log(`  GPU Telemetry   : ${startupTel.gpu} (${startupTel.vram_free_mib}/${startupTel.vram_total_mib} MiB, ${startupTel.temp_c}°C)`);
    console.log(`  Gamer Guards    : autoPauseGaming=${gamingAutoPause} | preventSleepAC=${preventSleep} | maxTemp=${maxTempC}°C`);
    console.log(`  Eligible Models : ${startupTel.eligible_models.join(', ') || '(none)'}`);
    console.log('==================================================================');
    if (TRANSPORT_MODE === 'reverse-ws') {
      connectReverseWs();
    } else {
      sendSignedHeartbeat();
    }
    hbTimer = setInterval(sendSignedHeartbeat, HEARTBEAT_INTERVAL_MS);
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  startWorkerDaemon().catch((err) => {
    console.error('[MAGMA-WORKER] Fatal startup error:', err?.message || String(err));
    process.exit(1);
  });
}
