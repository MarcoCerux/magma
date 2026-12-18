/**
 * Magma Standalone GPU Worker Daemon (KZ-024 Cloud Pilot)
 *
 * Designed for Vast.ai (Linux NVIDIA CUDA) or any consumer/workstation GPU host
 * running Node.js 22+ and Tether `@qvac/sdk@0.24.0`.
 *
 * Features:
 *  - Live `nvidia-smi` telemetry (GPU name, VRAM total/free, temperature °C)
 *  - EIP-191 signed heartbeats every 5s (`POST ${MAGMA_TRUST_NODE_URL}/p2p/heartbeat`)
 *  - Timing-safe `X-Magma-Worker-Token` authentication on incoming `/infer/stream`
 *  - On-demand `@qvac/sdk@0.24.0` model loading with +15% VRAM headroom
 *  - Strict Anti-Model-Downgrade (HTTP 503) and HITL Thermal Guard (HTTP 503)
 *  - NDJSON streaming (`meta`, `delta`, `done`)
 *
 * NEVER logs seed phrases, private keys, or worker join tokens.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export const WORKER_MODEL_SPECS = Object.freeze([
  { id: 'GEMMA4_4B_MULTIMODAL_Q4_K_M', cls: 'LaptopGpu', vram: 3200, supportsThinking: false },
  { id: 'HEALTHCARE_4B_MEDICAL_Q4_K_M', cls: 'LaptopGpu', vram: 3200, supportsThinking: false },
  { id: 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M', cls: 'LaptopGpu', vram: 3000, supportsThinking: false },
  { id: 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M', cls: 'EdgeFast', vram: 800, supportsThinking: false },
  { id: 'QWEN3_5_9B_MULTIMODAL_Q4_K_M', cls: 'LaptopGpu', vram: 6000, supportsThinking: true },
  { id: 'QWEN3_8B_INST_Q4_K_M', cls: 'LaptopGpu', vram: 5200, supportsThinking: true },
  { id: 'QWEN3_4B_INST_Q4_K_M', cls: 'LaptopGpu', vram: 2800, supportsThinking: true },
  { id: 'QWEN3_600M_INST_Q4', cls: 'EdgeFast', vram: 900, supportsThinking: true },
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

function resolveWorkerIdentity(env = process.env) {
  const seedPhrase = String(env.MAGMA_WDK_SEED_PHRASE || '').trim();
  const privateKey = String(env.MAGMA_WORKER_PRIVATE_KEY || env.MAGMA_WORKER_PK || '').trim();
  const hdIndex = Math.max(0, Math.floor(Number(env.MAGMA_WORKER_HD_INDEX ?? 3)));

  if (seedPhrase) {
    const wallet = HDNodeWallet.fromPhrase(seedPhrase, undefined, `m/44'/60'/0'/0/${hdIndex}`);
    return {
      mode: 'wdk-bip39',
      address: wallet.address,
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

async function startWorkerDaemon() {
  loadDotEnv(resolveEnvFilePath(ROOT, process.env));

  const TRUST_NODE_URL = String(process.env.MAGMA_TRUST_NODE_URL || 'http://127.0.0.1:7710').trim().replace(/\/+$/, '');
  const WORKER_PORT = Number(process.env.MAGMA_WORKER_PORT || 7810);
  const WORKER_BIND = String(process.env.MAGMA_WORKER_BIND || process.env.MAGMA_WORKER_HOST || '0.0.0.0').trim() || '0.0.0.0';
  const PUBLIC_ENDPOINT = String(
    process.env.MAGMA_WORKER_PUBLIC_ENDPOINT || process.env.MAGMA_WORKER_PUBLIC_URL || `http://127.0.0.1:${WORKER_PORT}`
  )
    .trim()
    .replace(/\/+$/, '');
  const JOIN_TOKEN = String(process.env.MAGMA_WORKER_JOIN_TOKEN || '').trim();
  const DEFAULT_MODEL = String(process.env.MAGMA_DEFAULT_MODEL || 'GEMMA4_4B_MULTIMODAL_Q4_K_M').trim();
  const MAX_TEMP_C = Number(process.env.MAGMA_MAX_TEMP_C || process.env.MAGMA_HITL_MAX_TEMP_C || 78);
  const HEARTBEAT_INTERVAL_MS = Math.max(2000, Number(process.env.MAGMA_HEARTBEAT_INTERVAL_MS || 5000));
  const MAX_CONCURRENT_JOBS = Math.max(1, Math.floor(Number(process.env.MAGMA_WORKER_MAX_CONCURRENT || 1)));

  const identity = resolveWorkerIdentity(process.env);
  const initialTel = readLiveGpuTelemetry(MAX_TEMP_C);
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
  let lastTokPerSec = 45.0;
  let heartbeatNonce = Math.floor(Date.now() / 1000);
  let heartbeatInFlight = false;
  let modelSwitchPromise = Promise.resolve();

  function sanitizeErr(msg) {
    let out = String(msg || '');
    if (process.env.MAGMA_WDK_SEED_PHRASE) {
      out = out.split(process.env.MAGMA_WDK_SEED_PHRASE).join('[REDACTED_MNEMONIC]');
    }
    if (process.env.MAGMA_WORKER_PRIVATE_KEY) {
      out = out.split(process.env.MAGMA_WORKER_PRIVATE_KEY).join('[REDACTED_PK]');
    }
    if (JOIN_TOKEN) {
      out = out.split(JOIN_TOKEN).join('[REDACTED_JOIN_TOKEN]');
    }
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

    // Serialize model load/unload transitions to prevent VRAM race conditions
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

  async function sendSignedHeartbeat() {
    if (heartbeatInFlight) return;
    heartbeatInFlight = true;
    try {
      const tel = readLiveGpuTelemetry(MAX_TEMP_C);
      heartbeatNonce += 1;
      const nowSecs = Math.floor(Date.now() / 1000);
      const payload = {
        worker: identity.address,
        endpoint: PUBLIC_ENDPOINT,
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
        transport_mode: process.env.MAGMA_P2P_TRANSPORT || 'direct-http',
        relay_url: process.env.MAGMA_HOLEPUNCH_RELAY_URL || '',
        peer_id: process.env.MAGMA_P2P_PEER_ID || HARDWARE_FP,
        is_local: false,
      };

      const signed = await identity.signHeartbeat(payload);
      const headers = { 'Content-Type': 'application/json' };
      if (JOIN_TOKEN) {
        headers['X-Magma-Worker-Token'] = JOIN_TOKEN;
      }
      const resp = await fetch(`${TRUST_NODE_URL}/p2p/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ payload: signed.payload, signature: signed.signature }),
      });
      if (!resp.ok) {
        const bodyTxt = await resp.text().catch(() => '');
        console.error(`[MAGMA-WORKER] Heartbeat rejected (HTTP ${resp.status}): ${sanitizeErr(bodyTxt.slice(0, 200))}`);
      }
    } catch (err) {
      console.error(`[MAGMA-WORKER] Heartbeat delivery error: ${sanitizeErr(err?.message || err)}`);
    } finally {
      heartbeatInFlight = false;
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${WORKER_PORT}`);
      const pathname = reqUrl.pathname;

      if (req.method === 'GET' && pathname === '/health') {
        const tel = readLiveGpuTelemetry(MAX_TEMP_C);
        return sendJson(res, 200, {
          ok: true,
          worker: identity.address,
          endpoint: PUBLIC_ENDPOINT,
          gpu: tel.gpu,
          vram_total_mib: tel.vram_total_mib,
          vram_free_mib: tel.vram_free_mib,
          temp_c: tel.temp_c,
          max_temp_c: MAX_TEMP_C,
          thermal_ok: tel.thermal_ok,
          active_model: loadedModelKey || 'none',
          active_jobs: activeJobs,
          max_concurrent_jobs: MAX_CONCURRENT_JOBS,
          eligible_models: tel.eligible_models,
        });
      }

      if (req.method === 'POST' && pathname === '/infer/stream') {
        if (JOIN_TOKEN) {
          const providedToken = req.headers['x-magma-worker-token'];
          if (!timingSafeTokenEqual(providedToken, JOIN_TOKEN)) {
            return sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid X-Magma-Worker-Token' });
          }
        }

        const tel = readLiveGpuTelemetry(MAX_TEMP_C);
        if (!tel.thermal_ok) {
          return sendJson(res, 503, {
            ok: false,
            error: `Thermal guard active: GPU temp ${tel.temp_c}°C exceeds MAGMA_MAX_TEMP_C (${MAX_TEMP_C}°C).`,
            temp_c: tel.temp_c,
            max_temp_c: MAX_TEMP_C,
          });
        }

        const body = JSON.parse((await readBody(req)) || '{}');
        const targetModelId = String(body.model_id || body.model || DEFAULT_MODEL).trim();
        const system = String(body.system || 'You are Magma running locally on Tether QVAC.').trim();
        const prompt = String(body.prompt || '').trim();
        const maxTokensRaw = Number(body.max_tokens || 512);
        const maxTokens = Number.isFinite(maxTokensRaw) && maxTokensRaw > 0 ? Math.min(2048, Math.floor(maxTokensRaw)) : 512;

        if (!prompt) {
          return sendJson(res, 400, { ok: false, error: 'Prompt is required.' });
        }

        const spec = WORKER_MODEL_SPECS.find((s) => s.id === targetModelId);
        if (!spec || !tel.eligible_models.includes(targetModelId)) {
          return sendJson(res, 503, {
            ok: false,
            error: `Anti-Model-Downgrade: model '${targetModelId}' does not fit in worker VRAM (+15% headroom required).`,
            model_id: targetModelId,
            vram_free_mib: tel.vram_free_mib,
            vram_total_mib: tel.vram_total_mib,
            eligible_models: tel.eligible_models,
          });
        }

        const activeModelHandle = await ensureModelReady(targetModelId);

        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        const writeEvent = (obj) => res.write(JSON.stringify(obj) + '\n');
        const t0 = Date.now();
        activeJobs += 1;

        try {
          writeEvent({
            type: 'meta',
            worker: identity.address,
            gpu: tel.gpu,
            tempC: tel.temp_c,
            vramFreeMib: tel.vram_free_mib,
            modelId: targetModelId,
          });

          const effectivePrompt = spec.supportsThinking && !prompt.includes('/think') && !prompt.includes('/no_think')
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
                writeEvent({ type: 'delta', content: ev.text, text: ev.text });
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
          const postTel = readLiveGpuTelemetry(MAX_TEMP_C);

          writeEvent({
            type: 'done',
            promptTokens,
            completionTokens,
            tokPerSec: Number((tokPerSec || lastTokPerSec).toFixed(1)),
            gpu: postTel.gpu,
            tempC: postTel.temp_c,
            elapsedMs,
          });
          res.end();
          return;
        } finally {
          activeJobs = Math.max(0, activeJobs - 1);
        }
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

  // Pre-load default model if it fits in VRAM
  const startupTel = readLiveGpuTelemetry(MAX_TEMP_C);
  if (startupTel.eligible_models.includes(DEFAULT_MODEL)) {
    try {
      await ensureModelReady(DEFAULT_MODEL);
    } catch (err) {
      console.error(`[MAGMA-WORKER] Deferred default model load (${DEFAULT_MODEL}): ${sanitizeErr(err?.message || err)}`);
    }
  }

  let hbTimer = null;
  async function shutdown() {
    if (hbTimer) clearInterval(hbTimer);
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
    console.log(`  Worker Address  : ${identity.address} (${identity.mode})`);
    console.log(`  Public Endpoint : ${PUBLIC_ENDPOINT}`);
    console.log(`  Trust Node URL  : ${TRUST_NODE_URL}`);
    console.log(`  GPU Telemetry   : ${startupTel.gpu} (${startupTel.vram_free_mib}/${startupTel.vram_total_mib} MiB, ${startupTel.temp_c}°C)`);
    console.log(`  Eligible Models : ${startupTel.eligible_models.join(', ') || '(none)'}`);
    console.log('==================================================================');
    sendSignedHeartbeat();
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
