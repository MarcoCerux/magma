/**
 * Magma Console Full-Stack Server (Node.js firmato OpenJS -> zero falsi positivi Norton!)
 * Serve `web/index.html` su http://127.0.0.1:7710 collegando in tempo reale:
 *  - Catalogo modelli con descrizioni chiare e sottolivelli Thinking (Fast / Deep Thinking)
 *  - Streaming token-by-token (NDJSON) di Thinking + Risposta via Tether `@qvac/sdk` v0.24.0
 *  - Telemetria LIVE della RTX 3070 (`nvidia-smi`) + Auto-Discovery Passaporto Hardware
 *  - Blockchain Ethereum locale Anvil (`MagmaComputeEscrow.sol` + `MockUSDT.sol` via `cast.exe`)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  GEMMA4_4B_MULTIMODAL_Q4_K_M,
  QWEN3_4B_INST_Q4_K_M,
  QWEN3_600M_INST_Q4,
  QWEN3_8B_INST_Q4_K_M,
  calcTokens,
  close,
  completion,
  loadModel,
  unloadModel,
} from '@qvac/sdk';

import {
  computeAuthoritativeCu,
  loadClientConfig,
  loadDotEnv,
  loadRuntimeAccounts,
} from './config-loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'web', 'index.html');

// Load .env (without overwriting shell env), CMDB feature flags, and required runtime accounts fail-fast
loadDotEnv(path.join(ROOT, '.env'));
const clientConfig = loadClientConfig({
  matrixPath: path.join(ROOT, 'workspace', 'CLIENT_CONFIG_MATRIX.yaml'),
  profileName: process.env.MAGMA_CLIENT_PROFILE,
});
const ACCOUNTS = loadRuntimeAccounts(process.env);

const PORT = Number(process.env.MAGMA_CONSOLE_PORT || 7710);
const RPC_URL = ACCOUNTS.RPC_URL;
const USDT_ADDR = ACCOUNTS.USDT_ADDR;
const ESCROW_ADDR = ACCOUNTS.ESCROW_ADDR;
const CAST_BIN = process.env.MAGMA_CAST_BIN || path.join(ROOT, '.tools', 'foundry', 'cast.exe');

const QVAC_PRESETS = {
  QWEN3_8B_INST_Q4_K_M,
  QWEN3_4B_INST_Q4_K_M,
  GEMMA4_4B_MULTIMODAL_Q4_K_M,
  QWEN3_600M_INST_Q4,
};

const CATALOG = [
  {
    id: 'QWEN3_8B_INST_Q4_K_M',
    name: { it: 'Qwen 3 8B (Top Laptop)', en: 'Qwen 3 8B (Top Laptop)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 5200,
    vramLabel: '~5.0 GB VRAM',
    mult: 4,
    supportsThinking: true,
    description: {
      it: 'Il modello più capace sulla RTX 3070: ottimo per traduzioni, coding Rust/Solidity e ragionamento. Usa modalità Fast per risposte in 1-2s.',
      en: 'Most capable model on RTX 3070: great for translations, Rust/Solidity coding, and reasoning. Use Fast mode for 1-2s replies.',
    },
  },
  {
    id: 'QWEN3_4B_INST_Q4_K_M',
    name: { it: 'Qwen 3 4B (Bilanciato)', en: 'Qwen 3 4B (Balanced)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 2800,
    vramLabel: '~2.6 GB VRAM',
    mult: 4,
    supportsThinking: true,
    description: {
      it: 'Ottimo compromesso velocità/qualità in italiano e inglese, leggero in VRAM e reattivo su GPU laptop.',
      en: 'Great speed/quality balance across languages, light on VRAM and snappy on laptop GPUs.',
    },
  },
  {
    id: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    name: { it: 'Gemma 4 4B (Google)', en: 'Gemma 4 4B (Google)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 3200,
    vramLabel: '~2.8 GB VRAM',
    mult: 4,
    supportsThinking: false,
    description: {
      it: 'Famiglia open-weight Google Gemma 4: scrittura naturale in italiano, chat quotidiana e sintesi rapida (senza overhead di thinking).',
      en: 'Google Gemma 4 open-weight family: natural writing, daily chat, and fast summaries with zero thinking overhead.',
    },
  },
  {
    id: 'QWEN3_600M_INST_Q4',
    name: { it: 'Qwen 3 0.6B (Edge Lite)', en: 'Qwen 3 0.6B (Edge Lite)' },
    cls: 'EdgeFast',
    classLabel: 'Class S • 1x CU',
    vram: 900,
    vramLabel: '~0.4 GB VRAM',
    mult: 1,
    supportsThinking: true,
    description: {
      it: 'Micro-modello ultra-economico (1x CU) per routing, classificazione e test veloci — non adatto a traduzioni o coding complessi.',
      en: 'Ultra-cheap micro-model (1x CU) for routing, classification, and quick tests — not meant for complex translations or coding.',
    },
  },
  {
    id: 'GEMMA4_31B_MULTIMODAL_Q4_K_M',
    name: { it: 'Gemma 4 31B (Workstation)', en: 'Gemma 4 31B (Workstation)' },
    cls: 'Workstation',
    classLabel: 'Class L • 12x CU',
    vram: 21000,
    vramLabel: '~24 GB VRAM',
    mult: 12,
    supportsThinking: false,
    description: {
      it: 'Modello pesante da Workstation (RTX 4090/5090). Selezionalo per testare il blocco Anti-Model-Downgrade sulla RTX 3070!',
      en: 'Heavy Workstation model (RTX 4090/5090). Select it to test live Anti-Model-Downgrade blocking on your RTX 3070!',
    },
  },
];

let modelId = null;
let currentModelKey = null;
let totalEpochCuWorked = 0;
const transcripts = new Map();
const sessionCuUsage = new Map();

function sanitizeSecretText(msg) {
  return String(msg || '')
    .replace(/--private-key\s+\S+/gi, '--private-key [REDACTED]')
    .replace(/0x[0-9a-fA-F]{64}/g, '0x[REDACTED]');
}

function readGpuPassport() {
  const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
  const thermalGuardEnabled = clientConfig.isFeatureEnabled('ff_hitl_thermal_guard');
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', timeout: 4000 }
    ).trim();
    const [gpu, total, free, temp] = out.split('\n')[0].split(',').map((s) => s.trim());
    const vramTotal = Number(total || 8192);
    const vramFree = Number(free || 0);
    const tempC = Number(temp || 0);
    const effectiveVram = Math.max(vramFree, vramTotal - 1200);
    const eligible = [];
    let maxClass = 'None';
    for (const m of CATALOG) {
      if (effectiveVram >= Math.ceil(m.vram * 1.15) && (!thermalGuardEnabled || tempC <= maxTempC)) {
        eligible.push(m.id);
        maxClass = m.cls;
      }
    }
    return {
      worker: ACCOUNTS.WORKER_ADDR,
      endpoint: `http://127.0.0.1:${PORT}`,
      gpu,
      vram_total_mib: vramTotal,
      vram_free_mib: vramFree,
      temp_c: tempC,
      max_class: maxClass,
      tok_per_sec: 45.0,
      active_model: currentModelKey || 'nessuno',
      eligible_models: eligible,
    };
  } catch {
    return {
      worker: ACCOUNTS.WORKER_ADDR,
      endpoint: `http://127.0.0.1:${PORT}`,
      gpu: 'NVIDIA GPU (fallback)',
      vram_free_mib: 6000,
      temp_c: 58,
      max_class: 'LaptopGpu',
      tok_per_sec: 45.0,
      active_model: currentModelKey || 'nessuno',
      eligible_models: ['QWEN3_8B_INST_Q4_K_M', 'QWEN3_4B_INST_Q4_K_M', 'GEMMA4_4B_MULTIMODAL_Q4_K_M', 'QWEN3_600M_INST_Q4'],
    };
  }
}

function castCall(target, sig, args = []) {
  const out = execFileSync(CAST_BIN, ['call', '--rpc-url', RPC_URL, target, sig, ...args], {
    encoding: 'utf8',
    timeout: 10000,
  }).trim();
  return Number(out.split(/\s+/)[0] || 0);
}

function castSend(pk, target, sig, args = []) {
  try {
    const out = execFileSync(
      CAST_BIN,
      ['send', '--rpc-url', RPC_URL, '--private-key', pk, target, sig, ...args],
      { encoding: 'utf8', timeout: 15000 }
    );
    const m = out.match(/transactionHash\s+(0x[0-9a-fA-F]+)/);
    return m ? m[1] : out.trim().slice(0, 66);
  } catch (err) {
    throw new Error(sanitizeSecretText(err?.stderr || err?.message || 'cast send failed'));
  }
}

function castKeccak(text) {
  return execFileSync(CAST_BIN, ['keccak', text], { encoding: 'utf8', timeout: 5000 }).trim();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
  });
  res.end(body);
}

async function countTokensSafe(text) {
  try {
    const r = await calcTokens({ modelId, text });
    if (typeof r === 'number') return r;
    if (r && typeof r.count === 'number') return r.count;
    if (r && typeof r.tokens === 'number') return r.tokens;
  } catch {}
  return Math.max(1, Math.ceil((text || '').length / 4));
}

async function ensureModelLoaded(targetKey) {
  const preset = QVAC_PRESETS[targetKey];
  if (!preset) {
    throw new Error(`Modello '${targetKey}' non caricabile su questo Worker.`);
  }
  if (currentModelKey === targetKey && modelId) {
    return modelId;
  }
  if (modelId) {
    console.log(`[MAGMA-CONSOLE] Scaricamento modello precedente (${currentModelKey}) dalla VRAM...`);
    try {
      await unloadModel({ modelId, clearStorage: false });
    } catch {}
    modelId = null;
    currentModelKey = null;
  }
  console.log(`[MAGMA-CONSOLE] Caricamento ${targetKey} su GPU locale via Tether QVAC...`);
  let lastBucket = -1;
  modelId = await loadModel({
    modelSrc: preset,
    modelConfig: { ctx_size: 4096 },
    onProgress: (p) => {
      if (p && typeof p.percentage === 'number') {
        const bucket = Math.floor(p.percentage / 10) * 10;
        if (bucket !== lastBucket) {
          lastBucket = bucket;
          const dl = ((p.downloaded || 0) / 1e6).toFixed(0);
          const tot = ((p.total || 0) / 1e6).toFixed(0);
          console.log(`[QVAC] Download ${targetKey}: ${p.percentage.toFixed(0)}% (${dl}/${tot} MB)`);
        }
      }
    },
  });
  currentModelKey = targetKey;
  console.log(`[MAGMA-CONSOLE] Modello pronto sulla RTX 3070: ${targetKey} (id=${modelId})`);
  return modelId;
}

async function initQvac() {
  // QWEN3_8B_INST_Q4_K_M è già in cache locale sul disco -> parte in pochi secondi!
  const configuredDefault = clientConfig.customOverrides?.default_model;
  const targetModel =
    configuredDefault && QVAC_PRESETS[configuredDefault] ? configuredDefault : 'QWEN3_8B_INST_Q4_K_M';
  await ensureModelLoaded(targetModel);
}

function readSubscriptionPool() {
  const netRaw = execFileSync(
    CAST_BIN,
    [
      'call',
      '--rpc-url',
      RPC_URL,
      ESCROW_ADDR,
      'networks(uint256)(uint256,address,string,uint8,bool,uint16,uint16,uint16,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)',
      '1',
    ],
    { encoding: 'utf8', timeout: 8000 }
  ).trim();
  const netLines = netRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return Number((netLines[15] || '0').split(/\s+/)[0] || 0);
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, `http://127.0.0.1:${PORT}`).pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html, 'utf8'),
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/locales/')) {
      const i18nEnabled = clientConfig.isFeatureEnabled('ff_i18n_auto_and_url');
      const lang = i18nEnabled
        ? pathname.replace('/locales/', '').replace('.json', '').replace(/[^a-z]/gi, '').toLowerCase()
        : 'en';
      const targetFile = path.join(ROOT, 'web', 'locales', `${lang === 'it' ? 'it' : 'en'}.json`);
      const jsonStr = fs.readFileSync(targetFile, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(jsonStr, 'utf8'),
      });
      res.end(jsonStr);
      return;
    }

    if (req.method === 'GET' && pathname === '/models') {
      return sendJson(res, 200, {
        active_model: currentModelKey,
        models: CATALOG,
      });
    }

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        status: 'ok',
        network: 'Magma Verified Alpha',
        tier: 'Verified',
        stake_usdt: 100000,
        workers_online: 1,
        active_model: currentModelKey,
        client_profile: clientConfig.profileName,
        deployed_version: clientConfig.deployedVersion,
        active_feature_flags: clientConfig.activeFlags,
      });
    }

    if (req.method === 'GET' && pathname === '/workers') {
      return sendJson(res, 200, [readGpuPassport()]);
    }

    if (req.method === 'GET' && pathname === '/balances') {
      const workerVault = castCall(ESCROW_ADDR, 'workerVaultBalance(uint256,address)(uint256)', ['1', ACCOUNTS.WORKER_ADDR]);
      const autoStakeRaw = execFileSync(
        CAST_BIN,
        ['call', '--rpc-url', RPC_URL, ESCROW_ADDR, 'workerAutoStake(uint256,address)(bool)', '1', ACCOUNTS.WORKER_ADDR],
        { encoding: 'utf8', timeout: 8000 }
      ).trim();
      const totalNetworkStake = castCall(ESCROW_ADDR, 'totalNetworkStake(uint256)(uint256)', ['1']);
      const subscriptionPool = readSubscriptionPool();
      const workerStakeRaw = execFileSync(
        CAST_BIN,
        ['call', '--rpc-url', RPC_URL, ESCROW_ADDR, 'stakers(uint256,address)(uint256,uint256,uint256)', '1', ACCOUNTS.WORKER_ADDR],
        { encoding: 'utf8', timeout: 8000 }
      ).trim();
      const workerStaked = Number((workerStakeRaw.split(/\r?\n/)[0] || '0').split(/\s+/)[0] || 0);

      return sendJson(res, 200, {
        ok: true,
        client: castCall(USDT_ADDR, 'balanceOf(address)(uint256)', [ACCOUNTS.CLIENT_ADDR]),
        worker: castCall(USDT_ADDR, 'balanceOf(address)(uint256)', [ACCOUNTS.WORKER_ADDR]),
        operator: castCall(USDT_ADDR, 'balanceOf(address)(uint256)', [ACCOUNTS.OPERATOR_ADDR]),
        staker: castCall(USDT_ADDR, 'balanceOf(address)(uint256)', [ACCOUNTS.STAKER_ADDR]),
        treasury: castCall(USDT_ADDR, 'balanceOf(address)(uint256)', [ACCOUNTS.GOV_ADDR]),
        worker_vault: workerVault,
        worker_auto_stake: autoStakeRaw === 'true',
        worker_staked: workerStaked,
        subscription_pool: subscriptionPool,
        total_network_stake: totalNetworkStake,
        client_addr: ACCOUNTS.CLIENT_ADDR,
        worker_addr: ACCOUNTS.WORKER_ADDR,
        operator_addr: ACCOUNTS.OPERATOR_ADDR,
        staker_addr: ACCOUNTS.STAKER_ADDR,
        treasury_addr: ACCOUNTS.GOV_ADDR,
      });
    }

    if (req.method === 'POST' && pathname === '/route') {
      const { model = '' } = JSON.parse((await readBody(req)) || '{}');
      const w = readGpuPassport();
      const antiDowngradeEnabled = clientConfig.isFeatureEnabled('ff_anti_model_downgrade');
      if (!antiDowngradeEnabled || w.eligible_models.includes(model)) {
        return sendJson(res, 200, { routed: true, model, worker: w.worker, gpu: w.gpu, temp_c: w.temp_c });
      }
      return sendJson(res, 503, {
        routed: false,
        model,
        reason: 'Nessun worker online soddisfa i requisiti hardware per questo modello (downgrade vietato)',
      });
    }

    if (req.method === 'POST' && pathname === '/subscribe') {
      castSend(ACCOUNTS.CLIENT_PK, USDT_ADDR, 'approve(address,uint256)', [ESCROW_ADDR, '10000000']);
      const tx_subscribe = castSend(ACCOUNTS.CLIENT_PK, ESCROW_ADDR, 'subscribe(uint256)', ['1']);
      return sendJson(res, 200, { ok: true, tx_subscribe });
    }

    if (req.method === 'POST' && pathname === '/session/open') {
      const { model = 'QWEN3_8B_INST_Q4_K_M', reward_usdt = 10000000 } = JSON.parse((await readBody(req)) || '{}');
      const w = readGpuPassport();
      if (clientConfig.isFeatureEnabled('ff_anti_model_downgrade') && !w.eligible_models.includes(model)) {
        return sendJson(res, 503, {
          ok: false,
          model,
          reason: 'Nessun worker idoneo per il modello richiesto (downgrade vietato)',
        });
      }
      const targetLoadModel = QVAC_PRESETS[model] ? model : 'QWEN3_8B_INST_Q4_K_M';
      await ensureModelLoaded(targetLoadModel);

      const taskId = castCall(ESCROW_ADDR, 'nextTaskId()(uint256)');
      const specHash = castKeccak(`magma:console:${model}:${Date.now()}`);
      const tx_dispatch = castSend(
        ACCOUNTS.OPERATOR_PK,
        ESCROW_ADDR,
        'dispatchSubscriptionTask(uint256,bytes32,uint256,uint64)',
        ['1', specHash, String(reward_usdt), '3600']
      );
      const tx_claim = castSend(ACCOUNTS.WORKER_PK, ESCROW_ADDR, 'claimTask(uint256)', [String(taskId)]);
      const sessionKey = String(taskId);
      transcripts.set(sessionKey, '');
      sessionCuUsage.set(sessionKey, { consumedCu: 0, totalTokens: 0 });
      return sendJson(res, 200, {
        ok: true,
        task_id: taskId,
        model,
        worker: w.worker,
        worker_endpoint: w.endpoint,
        gpu: w.gpu,
        tx_dispatch,
        tx_claim,
      });
    }

    // Streaming live NDJSON con supporto sottolivello Thinking (Fast /no_think vs Deep /think)
    if (req.method === 'POST' && pathname === '/session/chat/stream') {
      const {
        task_id,
        system = 'Sei Magma su Tether QVAC. Rispondi in italiano in modo chiaro e preciso.',
        prompt = '',
        thinking = false,
        workload = 'chat',
      } = JSON.parse((await readBody(req)) || '{}');

      const thinkingFlagEnabled = clientConfig.isFeatureEnabled('ff_qwen3_thinking_sublevel');
      const effectiveThinking = thinkingFlagEnabled ? Boolean(thinking) : false;

      const meta = CATALOG.find((m) => m.id === currentModelKey);
      const supportsThinking = Boolean(meta?.supportsThinking);
      const effectivePrompt = supportsThinking
        ? `${prompt} ${effectiveThinking ? '/think' : '/no_think'}`
        : prompt;

      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });

      const writeEvent = (obj) => res.write(JSON.stringify(obj) + '\n');
      const t0 = Date.now();

      const run = completion({
        modelId,
        history: [
          { role: 'system', content: system },
          { role: 'user', content: effectivePrompt },
        ],
        stream: true,
        captureThinking: true,
      });

      let tokPerSec = 0;
      for await (const ev of run.events) {
        if (ev.type === 'thinkingDelta' && ev.text) {
          if (effectiveThinking) {
            writeEvent({ type: 'thinking', text: ev.text });
          }
        } else if (ev.type === 'contentDelta' && ev.text) {
          writeEvent({ type: 'content', text: ev.text });
        } else if (ev.type === 'completionStats' && ev.stats?.tokensPerSecond) {
          tokPerSec = ev.stats.tokensPerSecond;
        }
      }

      const final = await run.final;
      const content = (final?.contentText || final?.raw?.fullText || '').trim();
      const thinkingText = (final?.thinkingText || '').trim();
      const elapsed_ms = Date.now() - t0;
      if (!tokPerSec && final?.stats?.tokensPerSecond) {
        tokPerSec = final.stats.tokensPerSecond;
      }

      const pt = await countTokensSafe(`${system}\n${prompt}`);
      const ct = await countTokensSafe(content + (effectiveThinking ? thinkingText : ''));
      const total_tokens = pt + ct;

      const cu_cost = computeAuthoritativeCu({
        totalTokens: total_tokens,
        workload,
        modelMult: meta?.mult || 1,
      });

      const sessionKey = String(task_id);
      const prev = transcripts.get(sessionKey) || '';
      transcripts.set(sessionKey, `${prev}U:${prompt}\nA:${content}\n`);

      const usage = sessionCuUsage.get(sessionKey) || { consumedCu: 0, totalTokens: 0 };
      usage.consumedCu += cu_cost;
      usage.totalTokens += total_tokens;
      sessionCuUsage.set(sessionKey, usage);
      const session_consumed_cu = usage.consumedCu;
      const session_remaining_cu = Math.max(0, 10000 - session_consumed_cu);

      const gpu_temp_c = readGpuPassport().temp_c;

      writeEvent({
        type: 'done',
        model: meta ? (meta.name.en || currentModelKey) : currentModelKey,
        thinking_enabled: supportsThinking && effectiveThinking,
        prompt_tokens: pt,
        completion_tokens: ct,
        total_tokens,
        cu_cost,
        session_consumed_cu,
        session_remaining_cu,
        elapsed_ms,
        tok_per_sec: Number(tokPerSec.toFixed(1)),
        gpu_temp_c,
      });
      res.end();
      return;
    }

    if (req.method === 'POST' && pathname === '/session/close') {
      const { task_id } = JSON.parse((await readBody(req)) || '{}');
      const sessionKey = String(task_id);
      const text = transcripts.get(sessionKey) || `magma-session-${task_id}`;
      const result_hash = castKeccak(text);

      // Metering CU autoritativo lato server (ignora qualsiasi consumed_cu inviato dal browser)
      const usage = sessionCuUsage.get(sessionKey);
      const authoritativeCu = usage ? usage.consumedCu : 0;
      const cuUsed = Math.max(10, Math.min(10000, Math.round(authoritativeCu)));

      const proRataEnabled = clientConfig.isFeatureEnabled('ff_pro_rata_cu_settlement');
      // Pro-rata esatto sulle Compute Units: 10.00 mUSDt / 10.000 CU = 1.000 micro-USDt per CU
      const settledMicroUsdt = proRataEnabled ? cuUsed * 1000 : 10000000;

      const tx_submit = castSend(ACCOUNTS.WORKER_PK, ESCROW_ADDR, 'submitResult(uint256,bytes32)', [
        String(task_id),
        result_hash,
      ]);
      const tx_settle = proRataEnabled
        ? castSend(
            ACCOUNTS.OPERATOR_PK,
            ESCROW_ADDR,
            'verifyAndSettleProRata(uint256,uint256)',
            [String(task_id), String(settledMicroUsdt)]
          )
        : castSend(
            ACCOUNTS.OPERATOR_PK,
            ESCROW_ADDR,
            'verifyAndSettle(uint256)',
            [String(task_id)]
          );

      totalEpochCuWorked += cuUsed;
      transcripts.delete(sessionKey);
      sessionCuUsage.delete(sessionKey);

      return sendJson(res, 200, {
        settled: true,
        task_id,
        consumed_cu: cuUsed,
        pro_rata_micro_usdt: settledMicroUsdt,
        settlement_mode: proRataEnabled ? 'pro_rata' : 'full',
        result_hash,
        tx_submit,
        tx_settle,
      });
    }

    if (req.method === 'POST' && pathname === '/worker/redeem') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const tx = castSend(ACCOUNTS.WORKER_PK, ESCROW_ADDR, 'redeemWorkerEarnings(uint256)', ['1']);
      return sendJson(res, 200, { ok: true, tx });
    }

    if (req.method === 'POST' && pathname === '/worker/restake') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const vault = castCall(ESCROW_ADDR, 'workerVaultBalance(uint256,address)(uint256)', ['1', ACCOUNTS.WORKER_ADDR]);
      if (vault <= 0) return sendJson(res, 400, { ok: false, error: 'Nessun saldo nel Worker Vault da mettere in staking.' });
      const tx = castSend(ACCOUNTS.WORKER_PK, ESCROW_ADDR, 'restakeWorkerEarnings(uint256,uint256)', ['1', String(vault)]);
      return sendJson(res, 200, { ok: true, amount: vault, tx });
    }

    if (req.method === 'POST' && pathname === '/worker/autostake') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const { enabled = false } = JSON.parse((await readBody(req)) || '{}');
      const tx = castSend(ACCOUNTS.WORKER_PK, ESCROW_ADDR, 'setWorkerAutoStake(uint256,bool)', ['1', enabled ? 'true' : 'false']);
      return sendJson(res, 200, { ok: true, enabled, tx });
    }

    if (req.method === 'POST' && pathname === '/epoch/breakage') {
      if (!clientConfig.isFeatureEnabled('ff_epoch_breakage_40_30_27_3')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_epoch_breakage_40_30_27_3' });
      }
      const pool = readSubscriptionPool();
      if (pool <= 0) {
        return sendJson(res, 400, { ok: false, error: 'Nessun breakage residuo nel subscriptionPool.' });
      }
      const weight = Math.max(1, totalEpochCuWorked);
      const tx = castSend(
        ACCOUNTS.OPERATOR_PK,
        ESCROW_ADDR,
        'settleEpochBreakage(uint256,uint256,address[],uint256[])',
        ['1', String(pool), `[${ACCOUNTS.WORKER_ADDR}]`, `[${weight}]`]
      );
      totalEpochCuWorked = 0;
      try { castSend(ACCOUNTS.OPERATOR_PK, ESCROW_ADDR, 'claimOperatorRewards(uint256)', ['1']); } catch {}
      try { castSend(ACCOUNTS.STAKER_PK, ESCROW_ADDR, 'claimStakerRewards(uint256)', ['1']); } catch {}
      try { castSend(ACCOUNTS.GOV_PK, ESCROW_ADDR, 'withdrawProtocolFees()', []); } catch {}
      return sendJson(res, 200, { ok: true, breakage_settled: pool, tx });
    }

    if (req.method === 'POST' && pathname === '/claim-all') {
      try { castSend(ACCOUNTS.OPERATOR_PK, ESCROW_ADDR, 'claimOperatorRewards(uint256)', ['1']); } catch {}
      try { castSend(ACCOUNTS.STAKER_PK, ESCROW_ADDR, 'claimStakerRewards(uint256)', ['1']); } catch {}
      try { castSend(ACCOUNTS.GOV_PK, ESCROW_ADDR, 'withdrawProtocolFees()', []); } catch {}
      return sendJson(res, 200, { ok: true });
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    const safeErrMsg = sanitizeSecretText(err?.message || String(err));
    console.error('[MAGMA-CONSOLE] Errore:', safeErrMsg);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: safeErrMsg });
    } else {
      res.write(JSON.stringify({ type: 'error', error: safeErrMsg }) + '\n');
      res.end();
    }
  }
});

async function shutdown() {
  server.close();
  if (modelId) { try { await unloadModel({ modelId, clearStorage: false }); } catch {} }
  try { await close(); } catch {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await initQvac();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`==================================================================`);
  console.log(`  MAGMA CONSOLE ONLINE -> http://127.0.0.1:${PORT}`);
  console.log(`  Profilo CMDB   : ${clientConfig.profileName} (${clientConfig.deployedVersion})`);
  console.log(`  Modello attivo : ${currentModelKey}`);
  console.log(`  EVM RPC        : ${RPC_URL}`);
  console.log(`==================================================================`);
});
