/**
 * Magma Console Full-Stack Server (Node.js firmato OpenJS -> zero falsi positivi Norton!)
 * Serve `web/index.html` su http://127.0.0.1:7710 collegando in tempo reale:
 *  - Catalogo modelli con descrizioni chiare e sottolivelli Thinking (Fast / Deep Thinking)
 *  - Streaming token-by-token (NDJSON) di Thinking + Risposta via Tether `@qvac/sdk` v0.24.0
 *  - Telemetria LIVE della RTX 3070 (`nvidia-smi`) + Auto-Discovery Passaporto Hardware
 *  - Blockchain Ethereum locale Anvil (`MagmaComputeEscrow.sol` + `MockUSDT.sol` via `cast.exe`)
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildCorsHeaders,
  checkPublicDemoAccess,
  checkSurfaceAccess,
  computeAuthoritativeCu,
  getDefaultStarterCu,
  getMicroUsdtPerCu,
  loadClientConfig,
  loadDotEnv,
  loadRuntimeAccounts,
  parseCorsOrigins,
  resolveEnvFilePath,
  timingSafeTokenEqual,
} from './config-loader.mjs';
import {
  deriveWdkAddresses,
  wdkCallContract,
  wdkKeccak,
  wdkSendContractTx,
} from './wdk-wallet.mjs';
import {
  deriveGaslessSmartAddresses,
  wdkGaslessSendContractTx,
} from './wdk-gasless.mjs';
import {
  P2PWorkerPool,
  signWorkerHeartbeat,
} from './p2p-mesh.mjs';
import {
  FREE_REF_TTL_SECS,
  FairUseRateLimiter,
  FreeTierLedger,
  deriveIpSubnet,
  isFreeTierModel,
  selectFreeTierWorker,
  signFreeRefCookie,
  verifyFreeRefCookie,
} from './freemium-engine.mjs';
import {
  compareSemver,
  verifyReleaseManifest,
} from './release-updater.mjs';
import {
  OPENAI_SSE_DONE,
  buildMagmaTransparencyHeaders,
  buildOpenAiChatCompletion,
  buildOpenAiModelsResponse,
  buildOpenAiSseChunk,
  parseOpenAiChatRequest,
} from './openai-bridge.mjs';
import {
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  handleMcpRequest,
} from './magma-mcp-server.mjs';
import {
  ReverseWorkerHub,
  WorkerInviteRegistry,
} from './reverse-ws.mjs';
import { UptimeStipendLedger } from './uptime-stipend-ledger.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'web', 'index.html');
const LAUNCHER_PATH = path.join(ROOT, 'web', 'launcher.html');

// Load .env (or MAGMA_ENV_FILE, e.g. .env.sepolia / .env.arbitrum-sepolia), CMDB feature flags, and runtime accounts fail-fast
loadDotEnv(resolveEnvFilePath(ROOT, process.env));
const clientConfig = loadClientConfig({
  matrixPath: path.join(ROOT, 'workspace', 'CLIENT_CONFIG_MATRIX.yaml'),
  profileName: process.env.MAGMA_CLIENT_PROFILE,
});
const wdkEnabled = clientConfig.isFeatureEnabled('ff_real_wdk_wallet');
const gaslessEnabled = wdkEnabled && clientConfig.isFeatureEnabled('ff_wdk_gasless_usdt');
const configuredGaslessRoles = Array.isArray(clientConfig.customOverrides?.gasless_roles)
  ? clientConfig.customOverrides.gasless_roles
  : ['client'];
const GASLESS_ROLES = new Set(gaslessEnabled ? configuredGaslessRoles : []);
const p2pEnabled = clientConfig.isFeatureEnabled('ff_multi_worker_p2p');
const updaterEnabled = clientConfig.isFeatureEnabled('ff_signed_release_updater');
const harnessGatewayEnabled = clientConfig.isFeatureEnabled('ff_agent_harness_gateway');
const psyCatalogEnabled = clientConfig.isFeatureEnabled('ff_qvac_psy_specialized_catalog');
const planStudioEnabled = clientConfig.isFeatureEnabled('ff_operator_plan_studio');
const fairRoutingEnabled = clientConfig.isFeatureEnabled('ff_weighted_fair_routing');
const freemiumEnabled = clientConfig.isFeatureEnabled('ff_freemium_pool');
const TOKENS_PER_CU =
  Number.isFinite(Number(clientConfig.customOverrides?.tokens_per_cu)) &&
  Number(clientConfig.customOverrides?.tokens_per_cu) > 0
    ? Number(clientConfig.customOverrides.tokens_per_cu)
    : 1000;
const MICRO_USDT_PER_CU = getMicroUsdtPerCu(clientConfig);
const DEFAULT_STARTER_CU = getDefaultStarterCu(clientConfig);
const ACCOUNTS = loadRuntimeAccounts(process.env, { wdkEnabled, gaslessEnabled });

const ROLE_ADDRESSES = wdkEnabled
  ? { governance: '', operator: '', staker: '', worker: '', client: '' }
  : {
      governance: ACCOUNTS.GOV_ADDR,
      operator: ACCOUNTS.OPERATOR_ADDR,
      staker: ACCOUNTS.STAKER_ADDR,
      worker: ACCOUNTS.WORKER_ADDR,
      client: ACCOUNTS.CLIENT_ADDR,
    };

if (wdkEnabled) {
  const count = ACCOUNTS.WDK_SINGLE_ACCOUNT ? 1 : 5;
  const eoaDerived = await deriveWdkAddresses(ACCOUNTS.WDK_SEED_PHRASE, count);
  const smartDerived =
    gaslessEnabled && GASLESS_ROLES.size > 0
      ? await deriveGaslessSmartAddresses(ACCOUNTS.WDK_SEED_PHRASE, ACCOUNTS.GASLESS_CONFIG, count)
      : null;
  const addrForRole = (role) =>
    GASLESS_ROLES.has(role) && smartDerived
      ? smartDerived[ACCOUNTS.ROLE_INDICES[role]]
      : eoaDerived[ACCOUNTS.ROLE_INDICES[role]];

  ROLE_ADDRESSES.governance = addrForRole('gov');
  ROLE_ADDRESSES.operator = addrForRole('operator');
  ROLE_ADDRESSES.staker = addrForRole('staker');
  ROLE_ADDRESSES.worker = addrForRole('worker');
  ROLE_ADDRESSES.client = addrForRole('client');
}

const PORT = Number(process.env.MAGMA_CONSOLE_PORT || 7710);
const BIND_HOST =
  String(process.env.MAGMA_CONSOLE_BIND || process.env.MAGMA_CONSOLE_HOST || '127.0.0.1').trim() || '127.0.0.1';
const PUBLIC_DEMO_MODE = ['true', '1', 'yes'].includes(
  String(process.env.MAGMA_PUBLIC_DEMO_MODE || '').trim().toLowerCase()
);
const NO_LOCAL_GPU = ['true', '1', 'yes'].includes(
  String(process.env.MAGMA_NO_LOCAL_GPU || '').trim().toLowerCase()
);
const ADMIN_TOKEN = String(process.env.MAGMA_ADMIN_TOKEN || '').trim();
const WORKER_JOIN_TOKEN = String(process.env.MAGMA_WORKER_JOIN_TOKEN || '').trim();
const CORS_ORIGINS = parseCorsOrigins(process.env.MAGMA_CORS_ORIGINS);
const RPC_URL = ACCOUNTS.RPC_URL;
const USDT_ADDR = ACCOUNTS.USDT_ADDR;
const ESCROW_ADDR = ACCOUNTS.ESCROW_ADDR;
const EXPLORER_URL = ACCOUNTS.EXPLORER_URL || '';
const CHAIN_NAME = ACCOUNTS.CHAIN_NAME || (wdkEnabled ? 'EVM' : 'Anvil Local');
const CAST_BIN = process.env.MAGMA_CAST_BIN || path.join(ROOT, '.tools', 'foundry', 'cast.exe');

const LOADABLE_MODEL_IDS = Object.freeze([
  'GEMMA4_4B_MULTIMODAL_Q4_K_M',
  'HEALTHCARE_4B_MEDICAL_Q4_K_M',
  'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
  'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
  'QWEN3_5_9B_MULTIMODAL_Q4_K_M',
  'QWEN3_8B_INST_Q4_K_M',
  'QWEN3_4B_INST_Q4_K_M',
  'QWEN3_600M_INST_Q4',
]);
let qvacSdk = null;
const QVAC_PRESETS = {};

async function loadQvacSdk() {
  if (NO_LOCAL_GPU) return null;
  if (qvacSdk) return qvacSdk;
  const mod = await import('@qvac/sdk');
  qvacSdk = mod;
  for (const key of LOADABLE_MODEL_IDS) {
    if (mod[key]) QVAC_PRESETS[key] = mod[key];
  }
  return qvacSdk;
}

const CATALOG = [
  {
    id: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    name: { it: 'Gemma 4 4B Multimodal (Google • Default)', en: 'Gemma 4 4B Multimodal (Google • Default)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 3200,
    vramLabel: '~2.8–5.4 GB VRAM',
    mult: 4,
    supportsThinking: false,
    family: 'Google Gemma 4',
    vertical: 'general-multimodal',
    description: {
      it: 'Modello Class M predefinito: scrittura naturale in italiano/inglese, multimodalità, chat quotidiana e sintesi rapida (zero overhead di thinking).',
      en: 'Default Class M model: natural writing, multimodality, daily chat, and fast summaries with zero thinking overhead.',
    },
  },
  {
    id: 'HEALTHCARE_4B_MEDICAL_Q4_K_M',
    name: { it: 'Tether MedPsy 4B (QVAC Psy — Medicina)', en: 'Tether MedPsy 4B (QVAC Psy — Medicine)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 3200,
    vramLabel: '~3.0 GB VRAM',
    mult: 4,
    supportsThinking: false,
    family: 'QVAC Psy',
    vertical: 'medicine',
    description: {
      it: 'Modello specialistico Tether QVAC Psy per dominio medico/clinico (triage informativo, letteratura biomedica, privacy 100% locale).',
      en: 'Tether QVAC Psy specialized medical/clinical model (informational triage, biomedical literature, 100% private local inference).',
    },
  },
  {
    id: 'TRANSLATEPSY_AFRISLM_4B_TRANSLATION_Q4_K_M',
    name: { it: 'Tether TranslatePsy 4B (QVAC Psy — Traduzione)', en: 'Tether TranslatePsy 4B (QVAC Psy — Translation)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 3000,
    vramLabel: '~2.9 GB VRAM',
    mult: 4,
    supportsThinking: false,
    family: 'QVAC Psy',
    vertical: 'translation',
    description: {
      it: 'Modello specialistico Tether QVAC Psy per traduzione neurale multilingue (inclusi linguaggi a basse risorse e AfriSLM) offline su GPU laptop.',
      en: 'Tether QVAC Psy specialized multilingual neural translation model (including low-resource & AfriSLM languages) running offline on laptop GPUs.',
    },
  },
  {
    id: 'VISIONPSY_NANO_460M_MULTIMODAL_Q4_K_M',
    name: { it: 'Tether VisionPsy Nano 460M (QVAC Psy — Vision)', en: 'Tether VisionPsy Nano 460M (QVAC Psy — Vision)' },
    cls: 'EdgeFast',
    classLabel: 'Class S • 1x CU',
    vram: 800,
    vramLabel: '~0.6 GB VRAM',
    mult: 1,
    supportsThinking: false,
    family: 'QVAC Psy',
    vertical: 'vision',
    description: {
      it: 'Micro-modello multimodale vision ultra-leggero Tether QVAC Psy (1x CU) per OCR, analisi immagini edge e dispositivi con VRAM ridotta.',
      en: 'Ultra-lightweight Tether QVAC Psy multimodal vision model (1x CU) for OCR, edge image analysis, and low-VRAM devices.',
    },
  },
  {
    id: 'QWEN3_5_9B_MULTIMODAL_Q4_K_M',
    name: { it: 'Qwen 3.5 9B Multimodal (Next-Gen Laptop)', en: 'Qwen 3.5 9B Multimodal (Next-Gen Laptop)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 6000,
    vramLabel: '~5.8 GB VRAM',
    mult: 4,
    supportsThinking: true,
    family: 'Qwen 3.5',
    vertical: 'multimodal-reasoning',
    description: {
      it: 'Next-Gen Qwen 3.5 9B multimodale con supporto Thinking: elevata qualità in coding, ragionamento e comprensione visiva su GPU 8 GB.',
      en: 'Next-Gen multimodal Qwen 3.5 9B with Thinking support: high accuracy in coding, reasoning, and visual understanding on 8 GB GPUs.',
    },
  },
  {
    id: 'QWEN3_8B_INST_Q4_K_M',
    name: { it: 'Qwen 3 8B (Top Laptop)', en: 'Qwen 3 8B (Top Laptop)' },
    cls: 'LaptopGpu',
    classLabel: 'Class M • 4x CU',
    vram: 5200,
    vramLabel: '~5.0 GB VRAM',
    mult: 4,
    supportsThinking: true,
    family: 'Qwen 3',
    vertical: 'coding-reasoning',
    description: {
      it: 'Ottimo per traduzioni, coding Rust/Solidity e ragionamento con sottolivelli Thinking (Fast / Deep).',
      en: 'Great for translations, Rust/Solidity coding, and reasoning with Thinking sublevels (Fast / Deep).',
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
    family: 'Qwen 3',
    vertical: 'general',
    description: {
      it: 'Ottimo compromesso velocità/qualità in italiano e inglese, leggero in VRAM e reattivo su GPU laptop.',
      en: 'Great speed/quality balance across languages, light on VRAM and snappy on laptop GPUs.',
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
    family: 'Qwen 3',
    vertical: 'edge-routing',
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
    family: 'Google Gemma 4',
    vertical: 'workstation',
    description: {
      it: 'Modello pesante da Workstation (RTX 4090/5090). Selezionalo per testare il blocco Anti-Model-Downgrade (HTTP 503) su GPU 8 GB!',
      en: 'Heavy Workstation model (RTX 4090/5090). Select it to test live Anti-Model-Downgrade blocking (HTTP 503) on 8 GB GPUs!',
    },
  },
  {
    id: 'QWEN3_8_27B_MULTIMODAL_UD_Q4_K_XL',
    name: { it: 'Qwen 3.8 27B Multimodal (Workstation)', en: 'Qwen 3.8 27B Multimodal (Workstation)' },
    cls: 'Workstation',
    classLabel: 'Class L • 12x CU',
    vram: 19000,
    vramLabel: '~20 GB VRAM',
    mult: 12,
    supportsThinking: true,
    family: 'Qwen 3.8',
    vertical: 'workstation',
    description: {
      it: 'Modello Next-Gen Class L da Workstation (~20 GB VRAM, 12x CU). Bloccato con HTTP 503 Anti-Model-Downgrade su GPU 8 GB.',
      en: 'Next-Gen Class L Workstation model (~20 GB VRAM, 12x CU). Blocked with HTTP 503 Anti-Model-Downgrade on 8 GB GPUs.',
    },
  },
  {
    id: 'QWEN3_8_FLASH_NEXT_177B_MULTIMODAL_UD_Q4_K_XL_SHARD',
    name: { it: 'Qwen 3.8 Flash-Next 177B MoE (Cluster XL)', en: 'Qwen 3.8 Flash-Next 177B MoE (Cluster XL)' },
    cls: 'ClusterXL',
    classLabel: 'Class XL • 30x CU',
    vram: 110000,
    vramLabel: '~110 GB VRAM',
    mult: 30,
    supportsThinking: true,
    family: 'Qwen 3.8',
    vertical: 'cluster-frontier',
    description: {
      it: 'Modello frontier MoE Class XL multi-GPU (~110 GB VRAM, 30x CU). Bloccato con HTTP 503 Anti-Model-Downgrade su nodi consumer 8 GB.',
      en: 'Frontier multi-GPU Class XL MoE model (~110 GB VRAM, 30x CU). Blocked with HTTP 503 Anti-Model-Downgrade on 8 GB consumer nodes.',
    },
  },
];

function getActiveCatalog() {
  return psyCatalogEnabled ? CATALOG : CATALOG.filter((m) => m.family !== 'QVAC Psy');
}

let modelId = null;
let currentModelKey = null;
let totalEpochCuWorked = 0;
const transcripts = new Map();
const sessionCuUsage = new Map();
const sessionPlanMeta = new Map();
const p2pPool = new P2PWorkerPool();
const WORKER_REGISTRY_PATH = String(
  process.env.MAGMA_WORKER_REGISTRY_PATH || path.join(ROOT, '.magma-worker-registry.json')
).trim();
const workerInviteRegistry = new WorkerInviteRegistry({
  persistPath: WORKER_REGISTRY_PATH,
  autoApprove: String(process.env.MAGMA_AUTO_APPROVE_WORKERS || '').toLowerCase() === 'true',
  pendingTtlSecs: Number(process.env.MAGMA_PENDING_PAIRING_TTL_SECS || 3600),
});
const UPTIME_LEDGER_PATH = String(
  process.env.MAGMA_UPTIME_LEDGER_PATH || path.join(ROOT, '.magma-uptime-ledger.json')
).trim();
const UPTIME_STIPEND_ENABLED = String(process.env.MAGMA_UPTIME_STIPEND_ENABLED || 'true').toLowerCase() !== 'false';
const uptimeStipendLedger = new UptimeStipendLedger({
  persistPath: UPTIME_LEDGER_PATH,
  currency: String(process.env.MAGMA_UPTIME_CURRENCY || 'EUR').trim().toUpperCase(),
  fleetMonthlyBudget: Number(process.env.MAGMA_UPTIME_FLEET_BUDGET ?? 60),
  perWorkerMonthlyCap: Number(process.env.MAGMA_UPTIME_MONTHLY_CAP_USD ?? process.env.MAGMA_UPTIME_WORKER_CAP ?? 20),
  discountVsVastPct: Number(process.env.MAGMA_UPTIME_DISCOUNT_VS_VAST_PCT ?? 20),
  useAutoGpuPricing: String(process.env.MAGMA_UPTIME_AUTO_GPU_PRICING || 'true').toLowerCase() !== 'false',
  enrollMode: String(process.env.MAGMA_UPTIME_ENROLL_MODE || 'whitelist').trim().toLowerCase(),
  intervalSecs: Number(process.env.MAGMA_UPTIME_INTERVAL_SECS ?? 900),
  minTokPerSec: Number(process.env.MAGMA_UPTIME_MIN_TOK_PER_SEC ?? 25),
  maxLatencyMs: Number(process.env.MAGMA_UPTIME_MAX_LATENCY_MS ?? 15000),
});
const reverseWorkerHub = new ReverseWorkerHub({
  p2pPool,
  inviteRegistry: workerInviteRegistry,
  stipendLedger: uptimeStipendLedger,
  sharedJoinToken: WORKER_JOIN_TOKEN,
});
const FREE_ROUTING_SECRET = process.env.MAGMA_FREE_ROUTING_SECRET || crypto.randomBytes(32).toString('hex');
const freeRateLimiter = new FairUseRateLimiter({
  maxPerHour: Number(clientConfig.customOverrides?.freemium_rate_limit_per_hour || 20),
  maxTokens: Number(clientConfig.customOverrides?.freemium_max_tokens || 512),
  maxPromptChars: 4000,
});
const freeLedger = new FreeTierLedger();
const runtimeFreeTierConfig = {
  active_bps: 300,
  breakage_bps: 1000,
  min_settle_interval: 0,
};
let localHeartbeatNonce = 0;
let cachedLocalWorkerStakeUsdt = 0;
let cachedLocalWorkerStakeTs = 0;
const WORKER_STAKE_CACHE_TTL_MS = 30_000;

async function getCachedLocalWorkerStakeUsdt() {
  const now = Date.now();
  if (now - cachedLocalWorkerStakeTs < WORKER_STAKE_CACHE_TTL_MS) {
    return cachedLocalWorkerStakeUsdt;
  }
  cachedLocalWorkerStakeTs = now;
  try {
    const stakedMicro = await chainCallWorkerStaked();
    cachedLocalWorkerStakeUsdt = Math.max(0, Number(stakedMicro || 0) / 1_000_000);
  } catch {
    // Keep previous cached stake on transient RPC errors
  }
  return cachedLocalWorkerStakeUsdt;
}

async function syncLocalWorkerIntoPool() {
  if (NO_LOCAL_GPU) {
    return null;
  }
  const w = readGpuPassport();
  localHeartbeatNonce += 1;
  const nowSecs = Math.floor(Date.now() / 1000);
  const rawPayload = {
    worker: w.worker,
    endpoint: w.endpoint,
    gpu: w.gpu,
    vram_total_mib: Number(w.vram_total_mib || 8192),
    vram_free_mib: Number(w.vram_free_mib || 6000),
    temp_c: Number(w.temp_c || 55),
    ac_power: true,
    max_class: w.max_class,
    tok_per_sec: Number(w.tok_per_sec || 45),
    active_model: w.active_model,
    eligible_models: w.eligible_models || [],
    hardware_fingerprint: `local-primary:${w.gpu}:${w.vram_total_mib || 8192}`,
    timestamp_secs: nowSecs,
    nonce: localHeartbeatNonce,
    transport_mode: process.env.MAGMA_P2P_TRANSPORT || 'direct-http',
    relay_url: process.env.MAGMA_HOLEPUNCH_RELAY_URL || '',
    peer_id: process.env.MAGMA_P2P_PEER_ID || 'local-primary',
    peer_ip: '127.0.0.1',
    peer_subnet: 'loopback',
    is_local: true,
  };

  let signature = null;
  if (wdkEnabled && ACCOUNTS.WDK_SEED_PHRASE) {
    try {
      const signed = await signWorkerHeartbeat({
        seedPhrase: ACCOUNTS.WDK_SEED_PHRASE,
        index: ACCOUNTS.ROLE_INDICES.worker ?? 3,
        payload: rawPayload,
      });
      signature = signed.signature;
    } catch {}
  }

  p2pPool.registerHeartbeat(rawPayload, signature, { requireSignature: false, nowSecs });
  const stakedUsdt = await getCachedLocalWorkerStakeUsdt();
  p2pPool.setWorkerStake(w.worker, stakedUsdt);
  return w;
}

function sanitizeSecretText(msg) {
  let out = String(msg || '');
  if (ACCOUNTS.WDK_SEED_PHRASE) {
    out = out.split(ACCOUNTS.WDK_SEED_PHRASE).join('[REDACTED_MNEMONIC]');
  }
  if (ADMIN_TOKEN) {
    out = out.split(ADMIN_TOKEN).join('[REDACTED_ADMIN_TOKEN]');
  }
  if (WORKER_JOIN_TOKEN) {
    out = out.split(WORKER_JOIN_TOKEN).join('[REDACTED_WORKER_TOKEN]');
  }
  if (ACCOUNTS.GASLESS_CONFIG) {
    for (const url of [ACCOUNTS.GASLESS_CONFIG.bundlerUrl, ACCOUNTS.GASLESS_CONFIG.paymasterUrl]) {
      if (url) out = out.split(url).join('[REDACTED_AA_ENDPOINT]');
    }
  }
  return out
    .replace(/([?&](?:api[_-]?key|apikey|token|key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/--private-key\s+\S+/gi, '--private-key [REDACTED]')
    .replace(/--mnemonic\s+["']?[^"'\n]+["']?/gi, '--mnemonic [REDACTED]')
    .replace(/0x[0-9a-fA-F]{64}/g, '0x[REDACTED]');
}

const CLASS_RANK = { None: 0, EdgeFast: 1, LaptopGpu: 2, Workstation: 3, ClusterXL: 4 };

function readGpuPassport() {
  if (NO_LOCAL_GPU) {
    return {
      worker: ROLE_ADDRESSES.worker,
      endpoint: `http://127.0.0.1:${PORT}`,
      gpu: 'None (0-GPU Trust Node)',
      vram_total_mib: 0,
      vram_free_mib: 0,
      temp_c: 0,
      max_class: 'None',
      tok_per_sec: 0,
      active_model: 'none',
      eligible_models: [],
    };
  }
  const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
  const thermalGuardEnabled = clientConfig.isFeatureEnabled('ff_hitl_thermal_guard');
  const activeCatalog = getActiveCatalog();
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
    for (const m of activeCatalog) {
      const isLoadable = LOADABLE_MODEL_IDS.includes(m.id);
      if (isLoadable && effectiveVram >= Math.ceil(m.vram * 1.15) && (!thermalGuardEnabled || tempC <= maxTempC)) {
        eligible.push(m.id);
        if ((CLASS_RANK[m.cls] || 0) > (CLASS_RANK[maxClass] || 0)) {
          maxClass = m.cls;
        }
      }
    }
    return {
      worker: ROLE_ADDRESSES.worker,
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
    const fallbackEligible = activeCatalog
      .filter((m) => LOADABLE_MODEL_IDS.includes(m.id) && m.vram <= 6000)
      .map((m) => m.id);
    return {
      worker: ROLE_ADDRESSES.worker,
      endpoint: `http://127.0.0.1:${PORT}`,
      gpu: 'NVIDIA GPU (fallback)',
      vram_total_mib: 8192,
      vram_free_mib: 6000,
      temp_c: 58,
      max_class: 'LaptopGpu',
      tok_per_sec: 45.0,
      active_model: currentModelKey || 'nessuno',
      eligible_models: fallbackEligible,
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

function formatCastArg(arg) {
  if (Array.isArray(arg)) return `[${arg.map((item) => String(item)).join(',')}]`;
  if (typeof arg === 'boolean') return arg ? 'true' : 'false';
  return String(arg);
}

async function chainSend(role, target, abiSignature, args = []) {
  if (gaslessEnabled && GASLESS_ROLES.has(role)) {
    try {
      return await wdkGaslessSendContractTx({
        seedPhrase: ACCOUNTS.WDK_SEED_PHRASE,
        gaslessConfig: ACCOUNTS.GASLESS_CONFIG,
        index: ACCOUNTS.ROLE_INDICES[role] ?? 0,
        to: target,
        abiSignature,
        args,
      });
    } catch (err) {
      const detail = sanitizeSecretText(err?.message || String(err));
      const failLoudErr = new Error(
        `ERC-4337 Gasless TX failed for role '${role}' (fail-loud: silent EOA fallback disabled in production). ` +
          `Check MAGMA_CANDIDE_POLICY_ID / Token Paymaster or switch explicitly to profile 'arbitrum-sepolia-eoa'. ` +
          `Detail: ${detail}`
      );
      failLoudErr.httpStatus = 502;
      throw failLoudErr;
    }
  }
  if (wdkEnabled) {
    return await wdkSendContractTx({
      seedPhrase: ACCOUNTS.WDK_SEED_PHRASE,
      rpcUrl: RPC_URL,
      index: ACCOUNTS.ROLE_INDICES[role] ?? 0,
      to: target,
      abiSignature,
      args,
    });
  }
  const pkByRole = {
    gov: ACCOUNTS.GOV_PK,
    operator: ACCOUNTS.OPERATOR_PK,
    staker: ACCOUNTS.STAKER_PK,
    worker: ACCOUNTS.WORKER_PK,
    client: ACCOUNTS.CLIENT_PK,
  };
  return castSend(pkByRole[role], target, abiSignature, args.map(formatCastArg));
}

async function chainCallUint(target, abiSignature, args = []) {
  if (wdkEnabled) {
    const res = await wdkCallContract({ rpcUrl: RPC_URL, to: target, abiSignature, args });
    return Number(res || 0n);
  }
  return castCall(target, abiSignature, args.map(formatCastArg));
}

async function chainCallBool(target, abiSignature, args = []) {
  if (wdkEnabled) {
    const res = await wdkCallContract({ rpcUrl: RPC_URL, to: target, abiSignature, args });
    return Boolean(res);
  }
  const raw = execFileSync(
    CAST_BIN,
    ['call', '--rpc-url', RPC_URL, target, abiSignature, ...args.map(formatCastArg)],
    { encoding: 'utf8', timeout: 8000 }
  ).trim();
  return raw === 'true';
}

async function chainCallStakerPosition(addr) {
  if (wdkEnabled) {
    const res = await wdkCallContract({
      rpcUrl: RPC_URL,
      to: ESCROW_ADDR,
      abiSignature: 'stakers(uint256,address)(uint256,uint256,uint256)',
      args: ['1', addr],
    });
    const arr = Array.isArray(res) ? res : [res, 0n, 0n];
    return {
      shares: Number(arr[0] || 0n),
      rewardDebt: Number(arr[1] || 0n),
      pendingRewards: Number(arr[2] || 0n),
    };
  }
  const raw = execFileSync(
    CAST_BIN,
    ['call', '--rpc-url', RPC_URL, ESCROW_ADDR, 'stakers(uint256,address)(uint256,uint256,uint256)', '1', addr],
    { encoding: 'utf8', timeout: 8000 }
  ).trim();
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return {
    shares: Number((lines[0] || '0').split(/\s+/)[0] || 0),
    rewardDebt: Number((lines[1] || '0').split(/\s+/)[0] || 0),
    pendingRewards: Number((lines[2] || '0').split(/\s+/)[0] || 0),
  };
}

async function chainCallUnbondingSummary(addr) {
  const requests = [];
  let unbondingAmount = 0;
  let unbondingUnlockAt = 0;

  for (let i = 0; i < 20; i += 1) {
    try {
      let shares = 0;
      let unlockTime = 0;
      let claimed = false;
      if (wdkEnabled) {
        const res = await wdkCallContract({
          rpcUrl: RPC_URL,
          to: ESCROW_ADDR,
          abiSignature: 'unbondingRequests(uint256,address,uint256)(uint256,uint256,bool)',
          args: ['1', addr, String(i)],
        });
        const arr = Array.isArray(res) ? res : [res, 0n, false];
        shares = Number(arr[0] || 0n);
        unlockTime = Number(arr[1] || 0n);
        claimed = Boolean(arr[2]);
      } else {
        const raw = execFileSync(
          CAST_BIN,
          [
            'call',
            '--rpc-url',
            RPC_URL,
            ESCROW_ADDR,
            'unbondingRequests(uint256,address,uint256)(uint256,uint256,bool)',
            '1',
            addr,
            String(i),
          ],
          { encoding: 'utf8', timeout: 8000 }
        ).trim();
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        shares = Number((lines[0] || '0').split(/\s+/)[0] || 0);
        unlockTime = Number((lines[1] || '0').split(/\s+/)[0] || 0);
        claimed = (lines[2] || '').toLowerCase() === 'true';
      }

      requests.push({ index: i, shares, unlock_time: unlockTime, claimed });
      if (!claimed && shares > 0) {
        unbondingAmount += shares;
        if (unlockTime > 0 && (unbondingUnlockAt === 0 || unlockTime < unbondingUnlockAt)) {
          unbondingUnlockAt = unlockTime;
        }
      }
    } catch {
      break;
    }
  }

  return { unbondingAmount, unbondingUnlockAt, requests };
}

async function chainCallWorkerStaked() {
  const pos = await chainCallStakerPosition(ROLE_ADDRESSES.worker);
  return pos.shares;
}

function chainKeccak(text) {
  return wdkEnabled ? wdkKeccak(text) : castKeccak(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  res.write(body);
  res.end();
}

async function countTokensSafe(text) {
  try {
    if (qvacSdk && modelId) {
      const r = await qvacSdk.calcTokens({ modelId, text });
      if (typeof r === 'number') return r;
      if (r && typeof r.count === 'number') return r.count;
      if (r && typeof r.tokens === 'number') return r.tokens;
    }
  } catch {}
  return Math.max(1, Math.ceil((text || '').length / 4));
}

async function ensureModelLoaded(targetKey) {
  if (NO_LOCAL_GPU) {
    throw new Error('Local GPU inference disabled (MAGMA_NO_LOCAL_GPU=true).');
  }
  const sdk = await loadQvacSdk();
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
      await sdk.unloadModel({ modelId, clearStorage: false });
    } catch {}
    modelId = null;
    currentModelKey = null;
  }
  console.log(`[MAGMA-CONSOLE] Caricamento ${targetKey} su GPU locale via Tether QVAC...`);
  let lastBucket = -1;
  modelId = await sdk.loadModel({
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
  console.log(`[MAGMA-CONSOLE] Modello pronto su GPU locale: ${targetKey} (id=${modelId})`);
  return modelId;
}

async function initQvac() {
  if (NO_LOCAL_GPU) {
    console.log('[MAGMA-CONSOLE] Modalita 0-GPU Trust Node attiva (MAGMA_NO_LOCAL_GPU=true): @qvac/sdk locale saltato.');
    return;
  }
  await loadQvacSdk();
  // GEMMA4_4B_MULTIMODAL_Q4_K_M è il modello Class M predefinito (leggero, veloce, zero thinking overhead)
  const configuredDefault = clientConfig.customOverrides?.default_model;
  const targetModel =
    configuredDefault && QVAC_PRESETS[configuredDefault] ? configuredDefault : 'GEMMA4_4B_MULTIMODAL_Q4_K_M';
  await ensureModelLoaded(targetModel);
}

function isRemoteWorkerPeer(peer) {
  if (!peer || peer.is_local) return false;
  const ep = String(peer.endpoint || '').trim();
  if (peer.transport_mode === 'reverse-ws' || ep.startsWith('reverse-ws://')) {
    return reverseWorkerHub.hasConnectedWorker(peer.worker);
  }
  if (!/^https?:\/\//i.test(ep)) return false;
  if (ep.includes(`127.0.0.1:${PORT}`) || ep.includes(`localhost:${PORT}`)) return false;
  return true;
}

function getAggregatedEligibleModels() {
  const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
  const eligibleSet = new Set();
  if (!NO_LOCAL_GPU) {
    const localW = readGpuPassport();
    for (const m of localW.eligible_models || []) eligibleSet.add(m);
  }
  for (const peer of p2pPool.listPeers({ maxTempC })) {
    if (!peer.healthy) continue;
    for (const m of peer.eligible_models || []) eligibleSet.add(m);
  }
  return [...eligibleSet];
}

/**
 * Dispatches streaming inference to a remote GPU Worker daemon (`POST ${peer.endpoint}/infer/stream`)
 * and parses NDJSON (`meta`, `delta`, `done`) events while updating peer telemetry.
 */
async function dispatchRemoteInferStream({
  peer,
  modelId: targetModelId,
  system,
  prompt,
  maxTokens,
  onMeta,
  onDelta,
}) {
  const baseUrl = String(peer.endpoint || '').trim().replace(/\/+$/, '');

  // KZ-025: Outbound-only reverse WebSocket worker dispatch (zero open router ports)
  if (peer.transport_mode === 'reverse-ws' || baseUrl.startsWith('reverse-ws://')) {
    const revStats = await reverseWorkerHub.dispatchInfer({
      peer,
      modelId: targetModelId,
      system,
      prompt,
      maxTokens,
      onMeta,
      onDelta,
    });
    const peerRecord = p2pPool.peers.get(String(peer.worker || '').trim().toLowerCase());
    if (peerRecord) {
      if (revStats.tokPerSec > 0) peerRecord.tok_per_sec = Number(revStats.tokPerSec.toFixed(1));
      if (revStats.tempC > 0) peerRecord.temp_c = revStats.tempC;
      peerRecord.active_model = targetModelId;
    }
    return {
      content: String(revStats.fullText || '').trim(),
      promptTokens: revStats.promptTokens || Math.max(1, Math.ceil(`${system}\n${prompt}`.length / 4)),
      completionTokens: revStats.completionTokens || Math.max(1, Math.ceil(String(revStats.fullText || '').length / 4)),
      tokPerSec: revStats.tokPerSec,
      gpu: revStats.gpu,
      tempC: revStats.tempC,
    };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (WORKER_JOIN_TOKEN) {
    headers['X-Magma-Worker-Token'] = WORKER_JOIN_TOKEN;
  }

  const upstream = await fetch(`${baseUrl}/infer/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model_id: targetModelId,
      system,
      prompt,
      max_tokens: maxTokens,
    }),
  });

  if (!upstream.ok) {
    let errText = `Remote worker HTTP ${upstream.status}`;
    try {
      const j = await upstream.json();
      if (j && j.error) errText = j.error;
    } catch {}
    const err = new Error(errText);
    err.httpStatus = upstream.status === 503 ? 503 : 502;
    throw err;
  }

  let fullText = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let tokPerSec = Number(peer.tok_per_sec || 0);
  let gpu = peer.gpu || 'Remote GPU';
  let tempC = Number(peer.temp_c || 0);

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type === 'meta') {
        if (ev.gpu) gpu = ev.gpu;
        if (Number.isFinite(Number(ev.tempC ?? ev.temp_c))) tempC = Number(ev.tempC ?? ev.temp_c);
        if (typeof onMeta === 'function') onMeta(ev);
      } else if (ev.type === 'delta' || ev.type === 'content') {
        const chunk = String(ev.content ?? ev.text ?? '');
        if (chunk) {
          fullText += chunk;
          if (typeof onDelta === 'function') onDelta(chunk);
        }
      } else if (ev.type === 'done') {
        if (Number.isFinite(Number(ev.promptTokens ?? ev.prompt_tokens))) {
          promptTokens = Number(ev.promptTokens ?? ev.prompt_tokens);
        }
        if (Number.isFinite(Number(ev.completionTokens ?? ev.completion_tokens))) {
          completionTokens = Number(ev.completionTokens ?? ev.completion_tokens);
        }
        if (Number.isFinite(Number(ev.tokPerSec ?? ev.tok_per_sec))) {
          tokPerSec = Number(ev.tokPerSec ?? ev.tok_per_sec);
        }
        if (ev.gpu) gpu = ev.gpu;
        if (Number.isFinite(Number(ev.tempC ?? ev.temp_c))) tempC = Number(ev.tempC ?? ev.temp_c);
      } else if (ev.type === 'error') {
        const err = new Error(String(ev.error || 'Remote worker inference failed'));
        err.httpStatus = 502;
        throw err;
      }
    }
  }

  // Update cached live telemetry on peer entry in p2pPool
  const peerRecord = p2pPool.peers.get(String(peer.worker || '').trim().toLowerCase());
  if (peerRecord) {
    if (tokPerSec > 0) peerRecord.tok_per_sec = Number(tokPerSec.toFixed(1));
    if (tempC > 0) peerRecord.temp_c = tempC;
    peerRecord.active_model = targetModelId;
  }

  return {
    content: fullText.trim(),
    promptTokens: promptTokens || Math.max(1, Math.ceil(`${system}\n${prompt}`.length / 4)),
    completionTokens: completionTokens || Math.max(1, Math.ceil(fullText.length / 4)),
    tokPerSec,
    gpu,
    tempC,
  };
}

let stipendSpotCheckInFlight = false;

async function runVerifiedUptimeSpotChecks({ creditMinutes } = {}) {
  if (stipendSpotCheckInFlight) {
    return { skipped: true, reason: 'spot-check already in progress', results: [] };
  }
  stipendSpotCheckInFlight = true;
  const results = [];
  try {
    const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
    const healthyRemotePeers = p2pPool
      .listPeers({ maxTempC })
      .filter(
        (p) =>
          p.healthy &&
          isRemoteWorkerPeer(p) &&
          Number(p.active_jobs || 0) === 0 &&
          uptimeStipendLedger.isWorkerEnrolled(p.worker, { transportMode: p.transport_mode })
      );

    for (const peer of healthyRemotePeers) {
      const eligible = Array.isArray(peer.eligible_models) ? peer.eligible_models : [];
      let targetModel = '';
      if (peer.active_model && eligible.includes(peer.active_model)) {
        targetModel = peer.active_model;
      } else if (eligible.includes('GEMMA4_4B_MULTIMODAL_Q4_K_M')) {
        targetModel = 'GEMMA4_4B_MULTIMODAL_Q4_K_M';
      } else if (eligible.includes('QWEN3_600M_INST_Q4')) {
        targetModel = 'QWEN3_600M_INST_Q4';
      } else if (eligible.length > 0) {
        targetModel = eligible[0];
      }
      if (!targetModel) continue;

      const t0 = Date.now();
      p2pPool.incrementWorkerLoad(peer.worker, 1);
      try {
        const stats = await dispatchRemoteInferStream({
          peer,
          modelId: targetModel,
          system: 'Be concise. Output only the requested sequence.',
          prompt: 'Count from 1 to 10 separated by commas.',
          maxTokens: 32,
        });
        const elapsedMs = Math.max(1, Date.now() - t0);
        const measuredTps =
          Number(stats.tokPerSec || 0) > 0
            ? Number(stats.tokPerSec)
            : Number(((Math.max(1, stats.completionTokens || 1) * 1000) / elapsedMs).toFixed(1));
        const hasOutput = String(stats.content || '').trim().length > 0;
        const rec = uptimeStipendLedger.recordCheckResult({
          worker: peer.worker,
          gpu: stats.gpu || peer.gpu,
          vramTotalMib: peer.vram_total_mib,
          transportMode: peer.transport_mode,
          passed: hasOutput,
          tokPerSec: measuredTps,
          elapsedMs,
          reason: hasOutput ? '' : 'empty completion output',
          ...(Number.isFinite(Number(creditMinutes)) ? { creditMinutes: Number(creditMinutes) } : {}),
        });
        results.push({
          worker: peer.worker,
          gpu: stats.gpu || peer.gpu,
          model: targetModel,
          elapsed_ms: elapsedMs,
          tok_per_sec: measuredTps,
          verified: rec.verified,
          credited_usd: rec.credited_usd,
          summary: rec.summary,
        });
      } catch (err) {
        const elapsedMs = Math.max(1, Date.now() - t0);
        const rec = uptimeStipendLedger.recordCheckResult({
          worker: peer.worker,
          gpu: peer.gpu,
          vramTotalMib: peer.vram_total_mib,
          transportMode: peer.transport_mode,
          passed: false,
          tokPerSec: 0,
          elapsedMs,
          reason: sanitizeSecretText(err?.message || 'spot-check error').slice(0, 140),
          ...(Number.isFinite(Number(creditMinutes)) ? { creditMinutes: Number(creditMinutes) } : {}),
        });
        results.push({
          worker: peer.worker,
          gpu: peer.gpu,
          model: targetModel,
          elapsed_ms: elapsedMs,
          tok_per_sec: 0,
          verified: false,
          credited_usd: 0,
          error: sanitizeSecretText(err?.message || 'spot-check error'),
          summary: rec.summary,
        });
      } finally {
        p2pPool.incrementWorkerLoad(peer.worker, -1);
      }
    }
    return { skipped: false, checked: results.length, results };
  } finally {
    stipendSpotCheckInFlight = false;
  }
}

function decodeWorkloadMask(mask) {
  const m = Number(mask || 0);
  const workloads = [];
  if (m & 1) workloads.push('chat');
  if (m & 2) workloads.push('code');
  if (m & 4) workloads.push('batch');
  if (m & 8) workloads.push('lora');
  return workloads;
}

function parseCastQuotedString(raw) {
  const s = String(raw || '').trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function formatSubscriptionPlan({
  id,
  networkId,
  name,
  priceUsdt,
  billingPeriodSecs,
  includedComputeUnits,
  topUpPricePer1kCu,
  allowedWorkloadMask,
  minJobComputeUnits,
  priorityTier,
  active,
}) {
  const numId = Number(id || 0);
  if (!Number.isFinite(numId) || numId <= 0) return null;
  const priceMicro = Number(priceUsdt || 0);
  const periodSecs = Number(billingPeriodSecs || 0);
  const includedCu = Number(includedComputeUnits || 0);
  const topUpMicro = Number(topUpPricePer1kCu || 0);
  const mask = Number(allowedWorkloadMask || 0);
  const minJobCu = Number(minJobComputeUnits || 0);
  const prio = Number(priorityTier || 0);
  const priceUsdtFloat = priceMicro / 1_000_000;
  const billingDays = Math.round(periodSecs / 86400);
  const pricePer1kCu = includedCu > 0 ? Number(((priceUsdtFloat / includedCu) * 1000).toFixed(4)) : 0;

  return {
    id: numId,
    network_id: Number(networkId || 1),
    name: String(name || `Plan #${numId}`),
    price_usdt_micro: priceMicro,
    price_usdt: priceUsdtFloat,
    billing_period_secs: periodSecs,
    billing_days: billingDays,
    included_cu: includedCu,
    topup_price_per_1k_cu_micro: topUpMicro,
    topup_price_per_1k_cu_usdt: topUpMicro / 1_000_000,
    price_per_1k_cu_usdt: pricePer1kCu,
    allowed_workload_mask: mask,
    allowed_workloads: decodeWorkloadMask(mask),
    min_job_cu: minJobCu,
    priority_tier: prio,
    active: Boolean(active),
  };
}

const SUBSCRIPTION_PLAN_ABI =
  'subscriptionPlans(uint256)(uint256,uint256,string,uint256,uint64,uint64,uint256,uint16,uint64,uint8,bool)';

async function readSubscriptionPlan(planId) {
  const idNum = Math.floor(Number(planId));
  if (!Number.isFinite(idNum) || idNum < 1) return null;

  if (wdkEnabled) {
    const res = await wdkCallContract({
      rpcUrl: RPC_URL,
      to: ESCROW_ADDR,
      abiSignature: SUBSCRIPTION_PLAN_ABI,
      args: [String(idNum)],
    });
    const arr = Array.isArray(res) ? res : [];
    if (arr.length < 11) return null;
    return formatSubscriptionPlan({
      id: arr[0],
      networkId: arr[1],
      name: arr[2],
      priceUsdt: arr[3],
      billingPeriodSecs: arr[4],
      includedComputeUnits: arr[5],
      topUpPricePer1kCu: arr[6],
      allowedWorkloadMask: arr[7],
      minJobComputeUnits: arr[8],
      priorityTier: arr[9],
      active: arr[10],
    });
  }

  const raw = execFileSync(
    CAST_BIN,
    ['call', '--rpc-url', RPC_URL, ESCROW_ADDR, SUBSCRIPTION_PLAN_ABI, String(idNum)],
    { encoding: 'utf8', timeout: 8000 }
  ).trim();
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 11) return null;
  const numLine = (idx) => Number((lines[idx] || '0').split(/\s+/)[0] || 0);
  return formatSubscriptionPlan({
    id: numLine(0),
    networkId: numLine(1),
    name: parseCastQuotedString(lines[2]),
    priceUsdt: numLine(3),
    billingPeriodSecs: numLine(4),
    includedComputeUnits: numLine(5),
    topUpPricePer1kCu: numLine(6),
    allowedWorkloadMask: numLine(7),
    minJobComputeUnits: numLine(8),
    priorityTier: numLine(9),
    active: (lines[10] || '').toLowerCase() === 'true',
  });
}

async function listSubscriptionPlans() {
  const nextId = await chainCallUint(ESCROW_ADDR, 'nextPlanId()(uint256)');
  const maxPlanId = Math.min(Math.max(0, nextId - 1), 50);
  const plans = [];
  for (let id = 1; id <= maxPlanId; id += 1) {
    try {
      const plan = await readSubscriptionPlan(id);
      if (plan) plans.push(plan);
    } catch {
      // skip unreadable plan slot
    }
  }
  return plans;
}

function extractClientIp(req) {
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return String(req?.socket?.remoteAddress || '127.0.0.1').trim();
}

function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const map = {};
  if (!raw) return map;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function extractFreeRefToken(req) {
  const headerToken = req?.headers?.['x-magma-free-ref'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookies = parseCookies(req);
  return typeof cookies.magma_free_ref === 'string' ? cookies.magma_free_ref.trim() : '';
}

async function readOnChainFreeTierState() {
  const fallback = {
    onchain_supported: false,
    active_bps: runtimeFreeTierConfig.active_bps,
    breakage_bps: runtimeFreeTierConfig.breakage_bps,
    min_settle_interval: runtimeFreeTierConfig.min_settle_interval,
    pool_micro: 0,
  };

  try {
    const poolMicro = await chainCallUint(ESCROW_ADDR, 'freeTierPool(uint256)(uint256)', ['1']);
    let activeBps = runtimeFreeTierConfig.active_bps;
    let breakageBps = runtimeFreeTierConfig.breakage_bps;
    let minSettleInterval = runtimeFreeTierConfig.min_settle_interval;

    for (const sig of [
      'freeTierConfig(uint256)(uint16,uint16,uint64,uint64)',
      'freeTierConfig(uint256)(uint16,uint16,uint64)',
    ]) {
      try {
        if (wdkEnabled) {
          const res = await wdkCallContract({ rpcUrl: RPC_URL, to: ESCROW_ADDR, abiSignature: sig, args: ['1'] });
          const arr = Array.isArray(res) ? res : [];
          if (arr.length >= 3) {
            activeBps = Number(arr[0] || 0n);
            breakageBps = Number(arr[1] || 0n);
            minSettleInterval = Number(arr[2] || 0n);
            break;
          }
        } else {
          const raw = execFileSync(
            CAST_BIN,
            ['call', '--rpc-url', RPC_URL, ESCROW_ADDR, sig, '1'],
            { encoding: 'utf8', timeout: 8000 }
          ).trim();
          const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (lines.length >= 3) {
            activeBps = Number((lines[0] || '0').split(/\s+/)[0] || 0);
            breakageBps = Number((lines[1] || '0').split(/\s+/)[0] || 0);
            minSettleInterval = Number((lines[2] || '0').split(/\s+/)[0] || 0);
            break;
          }
        }
      } catch {
        // try next signature variant
      }
    }

    return {
      onchain_supported: true,
      active_bps: activeBps,
      breakage_bps: breakageBps,
      min_settle_interval: minSettleInterval,
      pool_micro: Number(poolMicro || 0),
    };
  } catch {
    return fallback;
  }
}

async function readSubscriptionPool() {
  if (wdkEnabled) {
    const res = await wdkCallContract({
      rpcUrl: RPC_URL,
      to: ESCROW_ADDR,
      abiSignature:
        'networks(uint256)(uint256,address,string,uint8,bool,uint16,uint16,uint16,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)',
      args: ['1'],
    });
    return Number((Array.isArray(res) ? res[15] : 0n) || 0n);
  }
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

function serveHtml(res, html) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html, 'utf8'),
  });
  res.end(html);
}

function serveSurfaceHtml(res, surfaceName) {
  let html = fs.readFileSync(HTML_PATH, 'utf8');
  if (surfaceName && surfaceName !== 'all') {
    const inject = `<script>window.__MAGMA_SURFACE__ = '${surfaceName}';</script>\n</head>`;
    html = html.includes('</head>') ? html.replace('</head>', inject) : inject + html;
  }
  serveHtml(res, html);
}

const SURFACE_ROUTES = new Set(['/app', '/stake', '/worker', '/operator']);

const server = http.createServer(async (req, res) => {
  try {
    // 1. Strict CORS Allowlist (never reflects arbitrary origins, never `*`)
    const corsHeaders = buildCorsHeaders(req.headers.origin, CORS_ORIGINS);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.setHeader(k, v);
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const pathname = reqUrl.pathname;

    // 2. Public Demo Mode fail-closed security guard (MAGMA_PUBLIC_DEMO_MODE=true)
    const demoGuard = checkPublicDemoAccess({
      method: req.method,
      pathname,
      authHeader: req.headers.authorization,
      publicDemoMode: PUBLIC_DEMO_MODE,
      adminToken: ADMIN_TOKEN,
    });
    if (!demoGuard.allowed) {
      return sendJson(res, demoGuard.status || 403, { ok: false, error: demoGuard.error });
    }

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const surfacesEnabled = clientConfig.isFeatureEnabled('ff_role_separated_surfaces');
      const legacyMode = reqUrl.searchParams.get('legacy') === '1';
      if (surfacesEnabled && !legacyMode && fs.existsSync(LAUNCHER_PATH)) {
        return serveHtml(res, fs.readFileSync(LAUNCHER_PATH, 'utf8'));
      }
      return serveSurfaceHtml(res, 'all');
    }

    if (req.method === 'GET' && SURFACE_ROUTES.has(pathname)) {
      return serveSurfaceHtml(res, pathname.slice(1));
    }

    // Server-side Role Surface Isolation guard on all mutating POST endpoints
    if (req.method === 'POST' && clientConfig.isFeatureEnabled('ff_role_separated_surfaces')) {
      const guard = checkSurfaceAccess(req.headers['x-magma-surface'], pathname);
      if (!guard.allowed) {
        return sendJson(res, 403, { ok: false, error: guard.reason });
      }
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
        models: getActiveCatalog(),
      });
    }

    if (req.method === 'GET' && pathname === '/v1/models') {
      if (!harnessGatewayEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_agent_harness_gateway' });
      }
      if (clientConfig.isFeatureEnabled('ff_role_separated_surfaces')) {
        const guard = checkSurfaceAccess(req.headers['x-magma-surface'], pathname);
        if (!guard.allowed) {
          return sendJson(res, 403, { ok: false, error: guard.reason });
        }
      }
      await syncLocalWorkerIntoPool();
      const eligibleModels = getAggregatedEligibleModels();
      const annotatedCatalog = getActiveCatalog().map((m) => ({
        ...m,
        available: eligibleModels.includes(m.id),
      }));
      return sendJson(res, 200, buildOpenAiModelsResponse(annotatedCatalog), {
        'X-Magma-Profile': clientConfig.profileName,
        'X-Magma-Anti-Downgrade': 'enforced',
      });
    }

    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      if (!harnessGatewayEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_agent_harness_gateway' });
      }
      const reqBody = JSON.parse((await readBody(req)) || '{}');
      await syncLocalWorkerIntoPool();
      const eligibleModels = getAggregatedEligibleModels();
      const antiDowngradeEnabled = clientConfig.isFeatureEnabled('ff_anti_model_downgrade');
      const parsed = parseOpenAiChatRequest(reqBody, getActiveCatalog(), {
        eligibleModels: antiDowngradeEnabled ? eligibleModels : null,
        activeModelId: currentModelKey || 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
      });

      if (!parsed.ok) {
        return sendJson(
          res,
          parsed.status || 400,
          { error: parsed.error },
          {
            'X-Magma-Anti-Downgrade': 'enforced',
            'X-Magma-Profile': clientConfig.profileName,
          }
        );
      }

      const meta = CATALOG.find((m) => m.id === parsed.model) || CATALOG.find((m) => m.id === currentModelKey);
      let effectiveMaxTokens = parsed.maxTokens || null;
      const clientIp = extractClientIp(req);
      const ipSubnet = deriveIpSubnet(clientIp);

      // In Public Demo Mode, strictly enforce Free Tier fair-use rate limits & Class S/M gating
      if (PUBLIC_DEMO_MODE) {
        const existingToken = extractFreeRefToken(req);
        const verified = existingToken ? verifyFreeRefCookie(FREE_ROUTING_SECRET, existingToken) : { valid: false };
        const sessionId = verified.valid ? verified.payload.sid : '';
        const lease = freeRateLimiter.checkAndConsume({
          ipSubnet,
          sessionId,
          modelMeta: meta,
          requestedMaxTokens: parsed.maxTokens,
          promptLen: String(parsed.userPrompt || '').trim().length,
        });
        if (!lease.ok) {
          const extraHeaders = lease.retry_after_secs ? { 'Retry-After': String(lease.retry_after_secs) } : {};
          return sendJson(res, lease.status || 429, { error: { message: lease.error, type: 'magma_fair_use_error' }, ...lease }, extraHeaders);
        }
        effectiveMaxTokens = lease.effectiveMaxTokens;
      }

      // Select target worker (prefer remote worker if NO_LOCAL_GPU or routed via P2P pool)
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const rankedPeers = p2pPool.selectFairWorkerWithFailover(parsed.model, { maxTempC });
      const selectedPeer = rankedPeers[0] || null;
      const useRemoteWorker = Boolean(selectedPeer && isRemoteWorkerPeer(selectedPeer));

      if (!useRemoteWorker) {
        if (NO_LOCAL_GPU) {
          return sendJson(
            res,
            503,
            {
              error: {
                message: `No healthy remote GPU worker currently available for '${parsed.model}' (0-GPU Trust Node, Anti-Model-Downgrade enforced).`,
                type: 'magma_anti_downgrade_error',
                code: 'model_not_available_no_downgrade',
              },
            },
            {
              'X-Magma-Anti-Downgrade': 'enforced',
              'X-Magma-Profile': clientConfig.profileName,
            }
          );
        }
        await loadQvacSdk();
        if (!QVAC_PRESETS[parsed.model]) {
          return sendJson(
            res,
            503,
            {
              error: {
                message: `Model '${parsed.model}' is not loadable on this worker node (Anti-Model-Downgrade enforced).`,
                type: 'magma_anti_downgrade_error',
                code: 'model_not_available_no_downgrade',
              },
            },
            {
              'X-Magma-Anti-Downgrade': 'enforced',
              'X-Magma-Profile': clientConfig.profileName,
            }
          );
        }
        try {
          await ensureModelLoaded(parsed.model);
        } catch (loadErr) {
          return sendJson(
            res,
            503,
            {
              error: {
                message: `Requested QVAC model '${parsed.model}' is not currently loaded (${sanitizeSecretText(loadErr?.message || 'unavailable')}). Silent downgrade prohibited.`,
                type: 'magma_anti_downgrade_error',
                code: 'model_not_available_no_downgrade',
              },
            },
            {
              'X-Magma-Anti-Downgrade': 'enforced',
              'X-Magma-Profile': clientConfig.profileName,
            }
          );
        }
        if (!modelId) {
          return sendJson(
            res,
            503,
            {
              error: {
                message: `QVAC runtime model '${parsed.model}' is not ready (Anti-Model-Downgrade enforced).`,
                type: 'magma_anti_downgrade_error',
                code: 'model_not_available_no_downgrade',
              },
            },
            {
              'X-Magma-Anti-Downgrade': 'enforced',
              'X-Magma-Profile': clientConfig.profileName,
            }
          );
        }
      }

      const w = useRemoteWorker ? selectedPeer : readGpuPassport();
      const workerAddr = useRemoteWorker ? selectedPeer.worker : ROLE_ADDRESSES.worker;
      const thinkingFlagEnabled = clientConfig.isFeatureEnabled('ff_qwen3_thinking_sublevel');
      const effectiveThinking = thinkingFlagEnabled && !PUBLIC_DEMO_MODE ? Boolean(parsed.thinking) : false;
      const effectiveThinkingMode = effectiveThinking ? 'deep' : 'fast';
      const supportsThinking = Boolean(meta?.supportsThinking);
      const effectivePrompt = supportsThinking
        ? `${parsed.userPrompt} ${effectiveThinking ? '/think' : '/no_think'}`
        : parsed.userPrompt;

      const created = Math.floor(Date.now() / 1000);
      const completionId = `chatcmpl-magma-${Date.now()}`;

      // Resolve dynamic µUSDt/CU rate from active session plan when available, fallback to calibrated MICRO_USDT_PER_CU (50 µUSDt/CU)
      let activeMicroUsdtPerCu = MICRO_USDT_PER_CU;
      if (sessionPlanMeta.size > 0) {
        let lastPlanMeta = null;
        for (const pm of sessionPlanMeta.values()) lastPlanMeta = pm;
        if (lastPlanMeta && lastPlanMeta.maxCu > 0 && lastPlanMeta.maxBudgetMicro > 0) {
          activeMicroUsdtPerCu = Math.max(1, Math.round(lastPlanMeta.maxBudgetMicro / lastPlanMeta.maxCu));
        }
      }

      p2pPool.incrementWorkerLoad(workerAddr, 1);
      try {
        if (useRemoteWorker) {
          if (parsed.stream) {
            const prePromptTokens = await countTokensSafe(`${parsed.systemPrompt}\n${parsed.userPrompt}`);
            const preCu = computeAuthoritativeCu({
              totalTokens: prePromptTokens,
              workload: parsed.workload,
              modelMult: meta?.mult || 1,
              tokensPerCu: TOKENS_PER_CU,
            });
            const sseHeaders = {
              ...buildMagmaTransparencyHeaders({
                modelId: parsed.model,
                modelClass: meta?.cls || w.max_class,
                thinkingMode: effectiveThinkingMode,
                cuUsed: preCu,
                usdtMicroCost: preCu * activeMicroUsdtPerCu,
                workerId: workerAddr,
                profileName: clientConfig.profileName,
              }),
              'X-Magma-Worker-Gpu': String(w.gpu || 'Remote GPU'),
              'X-Magma-Worker-Temp': String(w.temp_c ?? 0),
            };
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              Connection: 'keep-alive',
              ...sseHeaders,
            });
            res.write(
              buildOpenAiSseChunk({
                id: completionId,
                model: parsed.model,
                delta: { role: 'assistant', content: '' },
                finishReason: null,
                created,
              })
            );
            const remoteStats = await dispatchRemoteInferStream({
              peer: selectedPeer,
              modelId: parsed.model,
              system: parsed.systemPrompt,
              prompt: effectivePrompt,
              maxTokens: effectiveMaxTokens || 512,
              onDelta: (chunk) => {
                res.write(
                  buildOpenAiSseChunk({
                    id: completionId,
                    model: parsed.model,
                    delta: { content: chunk },
                    finishReason: null,
                    created,
                  })
                );
              },
            });
            if (PUBLIC_DEMO_MODE) {
              const cuUsed = computeAuthoritativeCu({
                totalTokens: remoteStats.promptTokens + remoteStats.completionTokens,
                workload: parsed.workload,
                modelMult: meta?.mult || 1,
                tokensPerCu: TOKENS_PER_CU,
              });
              freeLedger.recordFreeCu(workerAddr, cuUsed);
            }
            res.write(
              buildOpenAiSseChunk({
                id: completionId,
                model: parsed.model,
                delta: {},
                finishReason: 'stop',
                created,
              })
            );
            res.write(OPENAI_SSE_DONE);
            res.end();
            return;
          }

          const remoteStats = await dispatchRemoteInferStream({
            peer: selectedPeer,
            modelId: parsed.model,
            system: parsed.systemPrompt,
            prompt: effectivePrompt,
            maxTokens: effectiveMaxTokens || 512,
          });
          const totalTokens = remoteStats.promptTokens + remoteStats.completionTokens;
          const cuUsed = computeAuthoritativeCu({
            totalTokens,
            workload: parsed.workload,
            modelMult: meta?.mult || 1,
            tokensPerCu: TOKENS_PER_CU,
          });
          if (PUBLIC_DEMO_MODE) freeLedger.recordFreeCu(workerAddr, cuUsed);
          const magmaHeaders = {
            ...buildMagmaTransparencyHeaders({
              modelId: parsed.model,
              modelClass: meta?.cls || w.max_class,
              thinkingMode: effectiveThinkingMode,
              cuUsed,
              usdtMicroCost: cuUsed * activeMicroUsdtPerCu,
              workerId: workerAddr,
              profileName: clientConfig.profileName,
            }),
            'X-Magma-Worker-Gpu': String(remoteStats.gpu || w.gpu || 'Remote GPU'),
            'X-Magma-Worker-Temp': String(remoteStats.tempC ?? w.temp_c ?? 0),
          };
          return sendJson(
            res,
            200,
            buildOpenAiChatCompletion({
              id: completionId,
              model: parsed.model,
              content: remoteStats.content,
              promptTokens: remoteStats.promptTokens,
              completionTokens: remoteStats.completionTokens,
              created,
              magmaHeaders,
            }),
            magmaHeaders
          );
        }

        const run = qvacSdk.completion({
          modelId,
          history: [
            { role: 'system', content: parsed.systemPrompt },
            { role: 'user', content: effectivePrompt },
          ],
          stream: true,
          captureThinking: true,
          ...(effectiveMaxTokens ? { maxTokens: effectiveMaxTokens } : {}),
        });

        if (parsed.stream) {
          const prePromptTokens = await countTokensSafe(`${parsed.systemPrompt}\n${parsed.userPrompt}`);
          const preCu = computeAuthoritativeCu({
            totalTokens: prePromptTokens,
            workload: parsed.workload,
            modelMult: meta?.mult || 1,
            tokensPerCu: TOKENS_PER_CU,
          });
          const sseHeaders = {
            ...buildMagmaTransparencyHeaders({
              modelId: parsed.model,
              modelClass: meta?.cls || w.max_class,
              thinkingMode: effectiveThinkingMode,
              cuUsed: preCu,
              usdtMicroCost: preCu * activeMicroUsdtPerCu,
              workerId: workerAddr,
              profileName: clientConfig.profileName,
            }),
            'X-Magma-Worker-Gpu': String(w.gpu || 'Local GPU'),
            'X-Magma-Worker-Temp': String(w.temp_c ?? 0),
          };

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            ...sseHeaders,
          });

          res.write(
            buildOpenAiSseChunk({
              id: completionId,
              model: parsed.model,
              delta: { role: 'assistant', content: '' },
              finishReason: null,
              created,
            })
          );

          for await (const ev of run.events) {
            if (ev.type === 'contentDelta' && ev.text) {
              res.write(
                buildOpenAiSseChunk({
                  id: completionId,
                  model: parsed.model,
                  delta: { content: ev.text },
                  finishReason: null,
                  created,
                })
              );
            }
          }
          await run.final;

          res.write(
            buildOpenAiSseChunk({
              id: completionId,
              model: parsed.model,
              delta: {},
              finishReason: 'stop',
              created,
            })
          );
          res.write(OPENAI_SSE_DONE);
          res.end();
          return;
        }

        for await (const _ev of run.events) {
          // Consume stream events until run.final resolves
        }
        const final = await run.final;
        const content = (final?.contentText || final?.raw?.fullText || '').trim();
        const thinkingText = (final?.thinkingText || '').trim();
        const pt = await countTokensSafe(`${parsed.systemPrompt}\n${parsed.userPrompt}`);
        const ct = await countTokensSafe(content + (effectiveThinking ? thinkingText : ''));
        const totalTokens = pt + ct;
        const cuUsed = computeAuthoritativeCu({
          totalTokens,
          workload: parsed.workload,
          modelMult: meta?.mult || 1,
          tokensPerCu: TOKENS_PER_CU,
        });
        if (PUBLIC_DEMO_MODE) freeLedger.recordFreeCu(workerAddr, cuUsed);
        const usdtMicroCost = cuUsed * activeMicroUsdtPerCu;
        const magmaHeaders = {
          ...buildMagmaTransparencyHeaders({
            modelId: parsed.model,
            modelClass: meta?.cls || w.max_class,
            thinkingMode: effectiveThinkingMode,
            cuUsed,
            usdtMicroCost,
            workerId: workerAddr,
            profileName: clientConfig.profileName,
          }),
          'X-Magma-Worker-Gpu': String(w.gpu || 'Local GPU'),
          'X-Magma-Worker-Temp': String(w.temp_c ?? 0),
        };

        return sendJson(
          res,
          200,
          buildOpenAiChatCompletion({
            id: completionId,
            model: parsed.model,
            content,
            promptTokens: pt,
            completionTokens: ct,
            created,
            magmaHeaders,
          }),
          magmaHeaders
        );
      } finally {
        p2pPool.incrementWorkerLoad(workerAddr, -1);
      }
    }

    if (req.method === 'GET' && pathname === '/mcp') {
      if (!harnessGatewayEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_agent_harness_gateway' });
      }
      return sendJson(
        res,
        405,
        {
          ok: false,
          error: 'Method Not Allowed: use POST /mcp for MCP Streamable HTTP JSON-RPC 2.0 requests.',
          protocolVersion: MCP_PROTOCOL_VERSION,
          serverInfo: MCP_SERVER_INFO,
        },
        {
          Allow: 'POST',
          'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
        }
      );
    }

    if (req.method === 'POST' && pathname === '/mcp') {
      if (!harnessGatewayEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_agent_harness_gateway' });
      }
      const rawBody = await readBody(req);
      let rpcBody;
      try {
        rpcBody = rawBody ? JSON.parse(rawBody) : {};
      } catch (parseErr) {
        return sendJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `Parse error: ${parseErr?.message || 'invalid JSON'}` },
        });
      }

      const rpcResp = await handleMcpRequest(rpcBody, {
        consoleUrl: `http://127.0.0.1:${PORT}`,
        fetchImpl: globalThis.fetch,
      });

      // MCP 2025-03-26 Streamable HTTP: notifications return 202 Accepted with empty body
      if (rpcResp === null || rpcResp === undefined) {
        res.writeHead(202, { 'MCP-Protocol-Version': MCP_PROTOCOL_VERSION });
        res.end();
        return;
      }

      return sendJson(res, 200, rpcResp, {
        'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
        'X-Magma-Profile': clientConfig.profileName,
      });
    }

    if (req.method === 'GET' && pathname === '/health') {
      await syncLocalWorkerIntoPool();
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const peersHealthy = p2pPool.listPeers({ maxTempC }).filter((p) => p.healthy).length;
      return sendJson(res, 200, {
        status: 'ok',
        network: 'Magma Verified Alpha',
        tier: 'Verified',
        stake_usdt: 100000,
        workers_online: NO_LOCAL_GPU ? peersHealthy : Math.max(1, peersHealthy),
        active_model: currentModelKey,
        client_profile: clientConfig.profileName,
        deployed_version: clientConfig.deployedVersion,
        active_feature_flags: clientConfig.activeFlags,
        wdk_enabled: wdkEnabled,
        gasless_enabled: gaslessEnabled,
        gasless_roles: Array.from(GASLESS_ROLES),
        gasless_fail_loud: true,
        multi_worker_p2p: p2pEnabled,
        signed_release_updater: updaterEnabled,
        agent_harness_gateway: harnessGatewayEnabled,
        operator_plan_studio: planStudioEnabled,
        weighted_fair_routing: fairRoutingEnabled,
        freemium_pool: freemiumEnabled,
        public_demo_mode: PUBLIC_DEMO_MODE,
        no_local_gpu: NO_LOCAL_GPU,
        tokens_per_cu: TOKENS_PER_CU,
        micro_usdt_per_cu: MICRO_USDT_PER_CU,
        default_starter_cu: DEFAULT_STARTER_CU,
        peers_healthy: peersHealthy,
        explorer_url: EXPLORER_URL,
        role_separated_surfaces: clientConfig.isFeatureEnabled('ff_role_separated_surfaces'),
      });
    }

    if (req.method === 'GET' && pathname === '/public/info') {
      await syncLocalWorkerIntoPool();
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const ipSubnet = deriveIpSubnet(extractClientIp(req));
      const existingToken = extractFreeRefToken(req);
      const verified = existingToken ? verifyFreeRefCookie(FREE_ROUTING_SECRET, existingToken) : { valid: false };
      const sessionId = verified.valid ? verified.payload.sid : '';
      const rateLimit = freeRateLimiter.peekStatus({ ipSubnet, sessionId });

      const allPeers = p2pPool.listPeers({ maxTempC });
      const healthyPeers = allPeers.filter((p) => p.healthy);
      const eligibleModels = getAggregatedEligibleModels();

      const sanitizedWorkers = allPeers.map((p) => {
        const wAddr = String(p.worker || '');
        const workerShort = wAddr.length > 14 ? `${wAddr.slice(0, 6)}...${wAddr.slice(-4)}` : wAddr;
        const state = p.quarantined
          ? 'quarantined'
          : p.overheated
            ? 'overheated'
            : p.stale
              ? 'stale'
              : p.healthy
                ? 'healthy'
                : 'offline';
        return {
          worker_short: workerShort,
          gpu: p.gpu,
          vram_free_mib: p.vram_free_mib,
          vram_total_mib: p.vram_total_mib,
          temp_c: p.temp_c,
          tok_per_sec: p.tok_per_sec,
          models: Array.isArray(p.eligible_models) ? [...p.eligible_models] : [],
          state,
        };
      });

      const activeCatalog = getActiveCatalog().map((m) => ({
        id: m.id,
        name: m.name,
        cls: m.cls,
        classLabel: m.classLabel,
        vramLabel: m.vramLabel,
        mult: m.mult,
        family: m.family,
        vertical: m.vertical,
        available: eligibleModels.includes(m.id),
      }));

      return sendJson(res, 200, {
        ok: true,
        version: clientConfig.deployedVersion,
        public_demo_mode: PUBLIC_DEMO_MODE,
        no_local_gpu: NO_LOCAL_GPU,
        freemium_enabled: freemiumEnabled,
        rate_limit: rateLimit,
        workers_online: healthyPeers.length,
        workers: sanitizedWorkers,
        free_models: activeCatalog.filter(isFreeTierModel),
        pro_models: activeCatalog.filter((m) => !isFreeTierModel(m)),
      });
    }

    if (req.method === 'GET' && pathname === '/plans') {
      const plans = await listSubscriptionPlans();
      return sendJson(res, 200, {
        ok: true,
        tokens_per_cu: TOKENS_PER_CU,
        micro_usdt_per_cu: MICRO_USDT_PER_CU,
        default_starter_cu: DEFAULT_STARTER_CU,
        operator_plan_studio: planStudioEnabled,
        plans,
      });
    }

    if (req.method === 'POST' && pathname === '/operator/plans/create') {
      if (!planStudioEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_operator_plan_studio' });
      }
      const {
        name,
        price_usdt,
        billing_days = 30,
        included_cu,
        topup_price_per_1k_cu = 0.06,
        allowed_workload_mask = 3,
        min_job_cu = 0,
        priority_tier = 1,
      } = JSON.parse((await readBody(req)) || '{}');

      const cleanName = String(name || '').trim();
      const priceNum = Number(price_usdt);
      const daysNum = Number(billing_days);
      const cuNum = Number(included_cu);
      const topUpNum = Number(topup_price_per_1k_cu);
      const maskNum = Number(allowed_workload_mask);
      const minJobCuNum = Number(min_job_cu);
      const prioNum = Number(priority_tier);

      if (!cleanName || cleanName.length > 64) {
        return sendJson(res, 400, { ok: false, error: 'Invalid plan name (must be 1..64 characters).' });
      }
      if (!Number.isFinite(priceNum) || priceNum <= 0) {
        return sendJson(res, 400, { ok: false, error: 'Invalid price_usdt (must be > 0).' });
      }
      if (!Number.isFinite(daysNum) || daysNum < 1 || daysNum > 365) {
        return sendJson(res, 400, { ok: false, error: 'Invalid billing_days (must be between 1 and 365).' });
      }
      if (!Number.isFinite(cuNum) || cuNum <= 0) {
        return sendJson(res, 400, { ok: false, error: 'Invalid included_cu (must be > 0).' });
      }
      if (!Number.isFinite(maskNum) || maskNum <= 0) {
        return sendJson(res, 400, { ok: false, error: 'Invalid allowed_workload_mask (must be > 0).' });
      }

      const priceMicro = Math.round(priceNum * 1_000_000);
      const periodSecs = Math.round(daysNum * 86400);
      const includedCuInt = Math.round(cuNum);
      const topUpMicro = Number.isFinite(topUpNum) ? Math.max(0, Math.round(topUpNum * 1_000_000)) : 0;
      const maskInt = Math.round(maskNum);
      const minJobCuInt = Number.isFinite(minJobCuNum) ? Math.max(0, Math.round(minJobCuNum)) : 0;
      const prioInt = Number.isFinite(prioNum) ? Math.max(0, Math.min(3, Math.round(prioNum))) : 1;

      const tx = await chainSend(
        'operator',
        ESCROW_ADDR,
        'createSubscriptionPlan(uint256,string,uint256,uint64,uint64,uint256,uint16,uint64,uint8)',
        [
          '1',
          cleanName,
          String(priceMicro),
          String(periodSecs),
          String(includedCuInt),
          String(topUpMicro),
          String(maskInt),
          String(minJobCuInt),
          String(prioInt),
        ]
      );
      const plans = await listSubscriptionPlans();
      return sendJson(res, 200, { ok: true, tx, plans });
    }

    if (req.method === 'POST' && pathname === '/operator/plans/toggle') {
      if (!planStudioEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_operator_plan_studio' });
      }
      const { plan_id, active } = JSON.parse((await readBody(req)) || '{}');
      const planIdNum = Math.floor(Number(plan_id));
      if (!Number.isFinite(planIdNum) || planIdNum < 1) {
        return sendJson(res, 400, { ok: false, error: 'Invalid plan_id (must be >= 1).' });
      }
      const nextActive = Boolean(active);
      const tx = await chainSend('operator', ESCROW_ADDR, 'setSubscriptionPlanActive(uint256,bool)', [
        String(planIdNum),
        nextActive,
      ]);
      const plans = await listSubscriptionPlans();
      return sendJson(res, 200, { ok: true, plan_id: planIdNum, active: nextActive, tx, plans });
    }

    if (req.method === 'GET' && pathname === '/free/status') {
      if (clientConfig.isFeatureEnabled('ff_role_separated_surfaces')) {
        const guard = checkSurfaceAccess(req.headers['x-magma-surface'], pathname);
        if (!guard.allowed) {
          return sendJson(res, 403, { ok: false, error: guard.reason });
        }
      }
      const ipSubnet = deriveIpSubnet(extractClientIp(req));
      const existingToken = extractFreeRefToken(req);
      const verified = existingToken ? verifyFreeRefCookie(FREE_ROUTING_SECRET, existingToken) : { valid: false };
      const sessionId = verified.valid ? verified.payload.sid : '';
      const status = freeRateLimiter.peekStatus({ ipSubnet, sessionId });
      return sendJson(res, 200, {
        ok: true,
        freemium_enabled: freemiumEnabled,
        rate_limit: status,
        models: getActiveCatalog().filter(isFreeTierModel),
      });
    }

    if (req.method === 'POST' && pathname === '/free/chat/stream') {
      if (!freemiumEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_freemium_pool' });
      }
      const reqBody = JSON.parse((await readBody(req)) || '{}');
      const {
        model,
        model_id,
        system = 'Sei Magma su Tether QVAC. Rispondi in modo chiaro, preciso e conciso.',
        prompt = '',
        preferred_worker = '',
        max_tokens = null,
        client_fingerprint = '',
      } = reqBody;

      if (preferred_worker && String(preferred_worker).trim()) {
        return sendJson(res, 400, {
          ok: false,
          error: 'preferred_worker steering is forbidden on free tier',
        });
      }

      const targetModelId = String(model_id || model || currentModelKey || 'GEMMA4_4B_MULTIMODAL_Q4_K_M').trim();
      const activeCatalog = getActiveCatalog();
      const modelMeta =
        activeCatalog.find((m) => m.id === targetModelId) ||
        CATALOG.find((m) => m.id === targetModelId) ||
        null;
      if (!modelMeta) {
        return sendJson(res, 404, { ok: false, error: `Unknown model '${targetModelId}'` });
      }

      const clientIp = extractClientIp(req);
      const ipSubnet = deriveIpSubnet(clientIp);
      const existingToken = extractFreeRefToken(req);
      const verified = existingToken ? verifyFreeRefCookie(FREE_ROUTING_SECRET, existingToken) : { valid: false };
      const sessionId = verified.valid ? verified.payload.sid : crypto.randomBytes(12).toString('hex');

      const lease = freeRateLimiter.checkAndConsume({
        ipSubnet,
        sessionId,
        modelMeta,
        requestedMaxTokens: max_tokens,
        promptLen: String(prompt || '').trim().length,
      });
      if (!lease.ok) {
        const extraHeaders = lease.retry_after_secs ? { 'Retry-After': String(lease.retry_after_secs) } : {};
        return sendJson(res, lease.status || 429, lease, extraHeaders);
      }

      await syncLocalWorkerIntoPool();
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const sel = selectFreeTierWorker(p2pPool.listPeers({ maxTempC }), {
        modelId: targetModelId,
        clientSubnet: ipSubnet,
        clientFingerprint: String(client_fingerprint || ''),
        preferredWorker: '',
        serverSecret: FREE_ROUTING_SECRET,
        serverNonce: crypto.randomBytes(8).toString('hex'),
        maxTempC,
        allowLocalhostSelfRoute: true,
      });
      if (!sel.ok) {
        return sendJson(res, sel.status || 503, { ok: false, error: sel.error });
      }

      const useRemoteWorker = isRemoteWorkerPeer(sel.worker);
      if (!useRemoteWorker) {
        if (NO_LOCAL_GPU) {
          return sendJson(res, 503, {
            ok: false,
            error: `No healthy remote GPU worker available for '${targetModelId}' (0-GPU Trust Node).`,
          });
        }
        await loadQvacSdk();
        if (!QVAC_PRESETS[targetModelId]) {
          return sendJson(res, 503, {
            ok: false,
            error: `Model '${targetModelId}' is not loadable on this worker node (Anti-Model-Downgrade enforced).`,
          });
        }
        await ensureModelLoaded(targetModelId);
      }

      // Build signed zero-PII attribution cookie (`magma_free_ref`, 7-day TTL)
      const workerAddr = sel.worker.worker;
      const mergedMap = new Map();
      if (verified.valid && Array.isArray(verified.payload.w)) {
        for (const [wAddr, wCu] of verified.payload.w) {
          const k = String(wAddr || '').toLowerCase();
          if (k && Number(wCu) > 0) mergedMap.set(k, [wAddr, Number(wCu)]);
        }
      }
      const wKey = workerAddr.toLowerCase();
      const prevEntry = mergedMap.get(wKey) || [workerAddr, 0];
      mergedMap.set(wKey, [workerAddr, prevEntry[1] + 1]);
      const signedRefToken = signFreeRefCookie(FREE_ROUTING_SECRET, {
        sid: sessionId,
        w: [...mergedMap.values()],
      });

      const workerGpuInitial = sel.worker.gpu || 'Magma GPU';
      const workerTempInitial = Number(sel.worker.temp_c || 0);
      const workerShort = workerAddr.length > 14 ? `${workerAddr.slice(0, 6)}...${workerAddr.slice(-4)}` : workerAddr;

      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Set-Cookie': `magma_free_ref=${encodeURIComponent(signedRefToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${FREE_REF_TTL_SECS}`,
        'X-Magma-Free-Ref': signedRefToken,
        'X-Magma-Model-Class': String(modelMeta?.cls || sel.worker.max_class || 'LaptopGpu'),
        'X-Magma-Anti-Downgrade': 'enforced',
        'X-Magma-Worker-Gpu': String(workerGpuInitial),
        'X-Magma-Worker-Temp': String(workerTempInitial),
      });

      const writeEvent = (obj) => res.write(JSON.stringify(obj) + '\n');
      const t0 = Date.now();
      const supportsThinking = Boolean(modelMeta?.supportsThinking);
      const effectivePrompt = supportsThinking ? `${prompt} /no_think` : prompt;

      writeEvent({
        type: 'meta',
        mode: 'free',
        model: modelMeta ? (modelMeta.name.en || targetModelId) : targetModelId,
        model_id: targetModelId,
        worker_short: workerShort,
        gpu: workerGpuInitial,
        temp_c: workerTempInitial,
        remote: useRemoteWorker,
      });

      p2pPool.incrementWorkerLoad(workerAddr, 1);
      try {
        let pt = 0;
        let ct = 0;
        let tokPerSec = 0;
        let finalGpu = workerGpuInitial;
        let finalTempC = workerTempInitial;

        if (useRemoteWorker) {
          let streamedChars = 0;
          const maxApproxChars = lease.effectiveMaxTokens * 6;
          const remoteStats = await dispatchRemoteInferStream({
            peer: sel.worker,
            modelId: targetModelId,
            system,
            prompt: effectivePrompt,
            maxTokens: lease.effectiveMaxTokens,
            onDelta: (chunk) => {
              if (streamedChars < maxApproxChars) {
                writeEvent({ type: 'content', text: chunk, content: chunk });
                streamedChars += chunk.length;
              }
            },
          });
          pt = remoteStats.promptTokens;
          ct = Math.min(lease.effectiveMaxTokens, remoteStats.completionTokens);
          tokPerSec = remoteStats.tokPerSec;
          finalGpu = remoteStats.gpu || finalGpu;
          finalTempC = remoteStats.tempC || finalTempC;
        } else {
          const run = qvacSdk.completion({
            modelId,
            history: [
              { role: 'system', content: system },
              { role: 'user', content: effectivePrompt },
            ],
            stream: true,
            captureThinking: false,
            maxTokens: lease.effectiveMaxTokens,
          });

          let streamedChars = 0;
          const maxApproxChars = lease.effectiveMaxTokens * 6;
          for await (const ev of run.events) {
            if (ev.type === 'contentDelta' && ev.text) {
              if (streamedChars < maxApproxChars) {
                writeEvent({ type: 'content', text: ev.text, content: ev.text });
                streamedChars += ev.text.length;
              }
            } else if (ev.type === 'completionStats' && ev.stats?.tokensPerSecond) {
              tokPerSec = ev.stats.tokensPerSecond;
            }
          }

          const final = await run.final;
          const content = (final?.contentText || final?.raw?.fullText || '').trim();
          if (!tokPerSec && final?.stats?.tokensPerSecond) {
            tokPerSec = final.stats.tokensPerSecond;
          }
          pt = await countTokensSafe(`${system}\n${prompt}`);
          ct = Math.min(lease.effectiveMaxTokens, await countTokensSafe(content));
          const localPassport = readGpuPassport();
          finalGpu = localPassport.gpu;
          finalTempC = localPassport.temp_c;
        }

        const elapsed_ms = Date.now() - t0;
        const total_tokens = pt + ct;
        const free_cu = computeAuthoritativeCu({
          totalTokens: total_tokens,
          workload: 'chat',
          modelMult: modelMeta?.mult || 1,
          tokensPerCu: TOKENS_PER_CU,
        });

        // CRITICAL: record ONLY in FreeTierLedger (NEVER in paid sessionCuUsage!)
        freeLedger.recordFreeCu(workerAddr, free_cu);

        writeEvent({
          type: 'done',
          mode: 'free',
          model: modelMeta ? (modelMeta.name.en || targetModelId) : targetModelId,
          worker: PUBLIC_DEMO_MODE ? workerShort : workerAddr,
          worker_short: workerShort,
          gpu: finalGpu,
          prompt_tokens: pt,
          completion_tokens: ct,
          promptTokens: pt,
          completionTokens: ct,
          total_tokens,
          free_cu,
          max_tokens: lease.effectiveMaxTokens,
          remaining_free_turns: lease.remaining,
          free_limit: lease.limit,
          reset_at_secs: lease.resetAtSecs,
          free_ref_token: signedRefToken,
          elapsed_ms,
          tok_per_sec: Number(tokPerSec.toFixed(1)),
          tokPerSec: Number(tokPerSec.toFixed(1)),
          gpu_temp_c: finalTempC,
          tempC: finalTempC,
        });
        res.end();
        return;
      } finally {
        p2pPool.incrementWorkerLoad(workerAddr, -1);
      }
    }

    if (req.method === 'GET' && pathname === '/operator/free-tier/status') {
      if (clientConfig.isFeatureEnabled('ff_role_separated_surfaces')) {
        const guard = checkSurfaceAccess(req.headers['x-magma-surface'], pathname);
        if (!guard.allowed) {
          return sendJson(res, 403, { ok: false, error: guard.reason });
        }
      }
      const onchain = await readOnChainFreeTierState();
      const settlement = freeLedger.computeSettlementPayload();
      return sendJson(res, 200, {
        ok: true,
        freemium_enabled: freemiumEnabled,
        onchain,
        ledger: settlement.summary,
        epoch_proof_root: settlement.epochProofRoot,
      });
    }

    if (req.method === 'POST' && pathname === '/operator/free-tier/config') {
      if (!freemiumEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_freemium_pool' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const activeBps = Math.round(Number(body.active_bps));
      const breakageBps = Math.round(Number(body.breakage_bps));
      const minSettleInterval = Math.max(0, Math.round(Number(body.min_settle_interval || 0)));

      if (!Number.isFinite(activeBps) || activeBps < 0 || activeBps > 1000) {
        return sendJson(res, 400, { ok: false, error: 'Invalid active_bps (must be 0..1000, i.e. 0%..10%).' });
      }
      if (!Number.isFinite(breakageBps) || breakageBps < 0 || breakageBps > 2500) {
        return sendJson(res, 400, { ok: false, error: 'Invalid breakage_bps (must be 0..2500, i.e. 0%..25%).' });
      }

      runtimeFreeTierConfig.active_bps = activeBps;
      runtimeFreeTierConfig.breakage_bps = breakageBps;
      runtimeFreeTierConfig.min_settle_interval = minSettleInterval;

      let tx = null;
      let onchainSupported = true;
      let warning = '';
      try {
        tx = await chainSend(
          'operator',
          ESCROW_ADDR,
          'configureFreeTier(uint256,uint16,uint16,uint64)',
          ['1', String(activeBps), String(breakageBps), String(minSettleInterval)]
        );
      } catch (err) {
        onchainSupported = false;
        warning = `Saved in runtime config; on-chain configureFreeTier unavailable on current escrow deployment (${sanitizeSecretText(err?.message || 'pre-v0.9.0 contract')}).`;
      }

      return sendJson(res, 200, {
        ok: true,
        onchain_supported: onchainSupported,
        active_bps: activeBps,
        breakage_bps: breakageBps,
        min_settle_interval: minSettleInterval,
        tx,
        warning,
      });
    }

    if (req.method === 'POST' && pathname === '/operator/free-tier/settle') {
      if (!freemiumEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_freemium_pool' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const onchain = await readOnChainFreeTierState();
      const settlement = freeLedger.computeSettlementPayload();

      if (settlement.computeWorkers.length === 0 && settlement.conversionWorkers.length === 0) {
        return sendJson(res, 400, {
          ok: false,
          error: 'No Free-Tier CU or conversion points recorded in current epoch yet.',
        });
      }

      const requestedAmount = Number(body.amount_micro);
      const settleAmountMicro =
        Number.isFinite(requestedAmount) && requestedAmount > 0
          ? Math.round(requestedAmount)
          : Number(onchain.pool_micro || 0);

      if (!onchain.onchain_supported) {
        return sendJson(res, 400, {
          ok: false,
          onchain_supported: false,
          error: 'On-chain settleFreeTierPool() requires v0.9.0 MagmaComputeEscrow deployment.',
          epoch_proof_root: settlement.epochProofRoot,
          ledger: settlement.summary,
        });
      }
      if (settleAmountMicro <= 0) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Free-Tier Pool on-chain balance is 0 mUSDt (self-funded from paid Active CU & Breakage).',
        });
      }

      const tx = await chainSend(
        'operator',
        ESCROW_ADDR,
        'settleFreeTierPool(uint256,uint256,address[],uint256[],address[],uint256[],bytes32)',
        [
          '1',
          String(settleAmountMicro),
          settlement.computeWorkers,
          settlement.computeWeights.map(String),
          settlement.conversionWorkers,
          settlement.conversionWeights.map(String),
          settlement.epochProofRoot,
        ]
      );
      freeLedger.resetEpoch();

      return sendJson(res, 200, {
        ok: true,
        settled_micro_usdt: settleAmountMicro,
        epoch_proof_root: settlement.epochProofRoot,
        ledger: settlement.summary,
        tx,
      });
    }

    if (req.method === 'GET' && pathname === '/updater/status') {
      return sendJson(res, 200, {
        ok: true,
        updater_enabled: updaterEnabled,
        current_version: clientConfig.deployedVersion,
        channel: clientConfig.customOverrides?.update_channel || 'pilot',
        platform: `${process.platform}-${process.arch}`,
        signature_required: true,
      });
    }

    if (req.method === 'POST' && pathname === '/updater/verify') {
      if (!updaterEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_signed_release_updater' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const manifest = body.manifest && typeof body.manifest === 'object' ? body.manifest : body;
      const expectedSignerAddr =
        body.expected_signer ||
        process.env.MAGMA_RELEASE_SIGNER_ADDR ||
        ROLE_ADDRESSES.governance;
      const check = verifyReleaseManifest({ manifest, expectedSignerAddr });
      const cmp = compareSemver(clientConfig.deployedVersion, manifest?.version || '');
      return sendJson(res, 200, {
        ok: true,
        verified: check.verified,
        update_available: Boolean(check.verified && cmp.updateAvailable),
        current_version: clientConfig.deployedVersion,
        candidate_version: String(manifest?.version || ''),
        signer: check.signer,
        reason: check.reason,
      });
    }

    if (req.method === 'GET' && (pathname === '/p2p/peers' || pathname === '/p2p/workers')) {
      await syncLocalWorkerIntoPool();
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const peers = p2pPool.listPeers({ maxTempC });
      const exposedPeers =
        PUBLIC_DEMO_MODE && pathname === '/p2p/workers'
          ? peers.map((p) => {
              const wAddr = String(p.worker || '');
              return {
                worker_short: wAddr.length > 14 ? `${wAddr.slice(0, 6)}...${wAddr.slice(-4)}` : wAddr,
                gpu: p.gpu,
                vram_free_mib: p.vram_free_mib,
                vram_total_mib: p.vram_total_mib,
                temp_c: p.temp_c,
                tok_per_sec: p.tok_per_sec,
                eligible_models: p.eligible_models,
                healthy: p.healthy,
                transport_mode: p.transport_mode,
              };
            })
          : peers;
      return sendJson(res, 200, {
        ok: true,
        p2p_enabled: p2pEnabled,
        peers_total: peers.length,
        peers_healthy: peers.filter((p) => p.healthy).length,
        peers: exposedPeers,
        workers: exposedPeers,
      });
    }

    if (req.method === 'POST' && pathname === '/p2p/heartbeat') {
      if (!p2pEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_multi_worker_p2p' });
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const hbPayload = body.payload && typeof body.payload === 'object' ? { ...body.payload } : { ...body };
      const workerAddr = String(hbPayload.worker || '').trim();
      if (workerAddr && workerInviteRegistry.isWorkerRevoked(workerAddr)) {
        return sendJson(res, 403, { ok: false, error: 'Worker address has been revoked by operator.' });
      }
      if (WORKER_JOIN_TOKEN) {
        const providedWorkerToken = req.headers['x-magma-worker-token'];
        const tokenValid = timingSafeTokenEqual(providedWorkerToken, WORKER_JOIN_TOKEN);
        const approvedByInvite = Boolean(workerAddr && workerInviteRegistry.isWorkerApproved(workerAddr));
        if (!tokenValid && !approvedByInvite) {
          return sendJson(res, 401, {
            ok: false,
            error: 'Invalid or missing X-Magma-Worker-Token (or unapproved worker identity)',
          });
        }
      }
      if (!hbPayload.peer_ip) {
        hbPayload.peer_ip = extractClientIp(req);
      }
      const signature = body.signature || '';
      const result = p2pPool.registerHeartbeat(hbPayload, signature, { requireSignature: true });
      const stipend = workerAddr
        ? uptimeStipendLedger.getWorkerSummary(workerAddr, {
            gpu: hbPayload.gpu,
            vramTotalMib: hbPayload.vram_total_mib,
            transportMode: hbPayload.transport_mode || 'direct-http',
          })
        : null;
      return sendJson(res, result.status || (result.ok ? 200 : 400), { ...result, stipend });
    }

    if (req.method === 'GET' && pathname === '/operator/invites') {
      const summary = workerInviteRegistry.listSummary();
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);
      const livePeers = p2pPool.listPeers({ maxTempC }).map((p) => ({
        worker: p.worker,
        gpu: p.gpu,
        temp_c: p.temp_c,
        vram_free_mib: p.vram_free_mib,
        vram_total_mib: p.vram_total_mib,
        tok_per_sec: p.tok_per_sec,
        active_model: p.active_model,
        transport_mode: p.transport_mode,
        healthy: Boolean(p.healthy),
        stale: Boolean(p.stale),
        reverse_ws_connected: reverseWorkerHub.hasConnectedWorker(p.worker),
        stipend_preview: uptimeStipendLedger.getWorkerSummary(p.worker, {
          gpu: p.gpu,
          vramTotalMib: p.vram_total_mib,
          transportMode: p.transport_mode,
        }),
      }));
      return sendJson(res, 200, {
        ok: true,
        auto_approve: summary.auto_approve,
        reverse_ws_connected: reverseWorkerHub.sessions.size,
        pending_count: summary.pending.length,
        pending: summary.pending,
        live_peers: livePeers,
        invites: summary.invites,
        workers: summary.workers,
        stipend: uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'POST' && pathname === '/operator/invites') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const created = workerInviteRegistry.createInvite({
        label: body.label || 'Founding GPU Worker',
        ttlSecs: body.ttl_secs ?? body.ttlSecs ?? 900,
      });
      return sendJson(res, 200, created);
    }

    if (req.method === 'POST' && pathname === '/operator/settings') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (typeof body.auto_approve === 'boolean') {
        workerInviteRegistry.autoApprove = body.auto_approve;
      }
      let stipendCfg = null;
      if (
        body.currency !== undefined ||
        body.fleet_monthly_budget !== undefined ||
        body.per_worker_monthly_cap !== undefined ||
        body.rate_usd_hr !== undefined ||
        body.monthly_cap_usd !== undefined ||
        body.discount_vs_vast_pct !== undefined ||
        body.use_auto_gpu_pricing !== undefined ||
        body.enroll_mode !== undefined
      ) {
        stipendCfg = uptimeStipendLedger.updateConfig({
          currency: body.currency,
          fleetMonthlyBudget: body.fleet_monthly_budget,
          perWorkerMonthlyCap: body.per_worker_monthly_cap,
          rateUsdPerHour: body.rate_usd_hr,
          monthlyCapUsd: body.monthly_cap_usd,
          discountVsVastPct: body.discount_vs_vast_pct,
          useAutoGpuPricing: body.use_auto_gpu_pricing,
          enrollMode: body.enroll_mode,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        auto_approve: workerInviteRegistry.autoApprove,
        ...(stipendCfg ? { stipend_config: stipendCfg } : {}),
        stipend: uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'POST' && pathname === '/operator/stipend/enroll') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const peerRec = p2pPool.peers.get(String(body.worker || '').trim().toLowerCase());
      const updated = uptimeStipendLedger.setWorkerEnrollment({
        worker: body.worker || '',
        enrolled: body.enrolled,
        gpu: body.gpu || peerRec?.gpu || '',
        vramTotalMib: body.vram_total_mib ?? peerRec?.vram_total_mib ?? 0,
        transportMode: body.transport_mode || peerRec?.transport_mode || '',
        tag: body.tag,
        customRateHr: body.custom_rate_hr,
        customMonthlyCap: body.custom_monthly_cap,
      });
      if (!updated.ok) {
        return sendJson(res, updated.status || 400, updated);
      }
      return sendJson(res, 200, {
        ...updated,
        stipend: uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'GET' && pathname === '/operator/stipend') {
      return sendJson(res, 200, {
        ok: true,
        enabled: UPTIME_STIPEND_ENABLED,
        ...uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'POST' && pathname === '/operator/stipend/check-now') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const run = await runVerifiedUptimeSpotChecks({
        creditMinutes: body.credit_minutes,
      });
      return sendJson(res, 200, {
        ok: true,
        ...run,
        stipend: uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'POST' && pathname === '/operator/stipend/mark-paid') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const settled = uptimeStipendLedger.markPaid({
        worker: body.worker || '',
        amountUsd: body.amount_usd,
        txRef: body.tx_ref || 'usdt-arbitrum-payout',
      });
      if (!settled.ok) {
        return sendJson(res, settled.status || 400, settled);
      }
      return sendJson(res, 200, {
        ...settled,
        stipend: uptimeStipendLedger.getFleetSummary(),
      });
    }

    if (req.method === 'POST' && pathname === '/operator/workers/approve') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const approved = workerInviteRegistry.approveWorker({
        worker: body.worker || '',
        pairingCode: body.pairing_code || body.pairingCode || '',
        label: body.label || '',
      });
      if (!approved.ok) {
        return sendJson(res, approved.status || 404, approved);
      }
      const promotedLive = reverseWorkerHub.promotePendingWorker(approved.worker);
      return sendJson(res, 200, { ...approved, promoted_live: promotedLive });
    }

    if (req.method === 'POST' && pathname === '/operator/workers/reject') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rejected = workerInviteRegistry.rejectPendingWorker({
        worker: body.worker || '',
        pairingCode: body.pairing_code || body.pairingCode || '',
      });
      if (!rejected.ok) {
        return sendJson(res, rejected.status || 404, rejected);
      }
      reverseWorkerHub.disconnectWorker(rejected.worker, 'Pairing request rejected by operator');
      return sendJson(res, 200, rejected);
    }

    if (req.method === 'POST' && pathname === '/operator/workers/revoke') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const targetWorker = String(body.worker || '').trim();
      const result = workerInviteRegistry.revokeWorker(targetWorker);
      if (!result.ok) {
        return sendJson(res, result.status || 400, result);
      }
      reverseWorkerHub.disconnectWorker(targetWorker, 'Worker revoked by operator');
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && pathname === '/p2p/spot-check') {
      if (!p2pEnabled) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_multi_worker_p2p' });
      }
      await syncLocalWorkerIntoPool();
      const body = JSON.parse((await readBody(req)) || '{}');
      const targetWorker = body.worker || ROLE_ADDRESSES.worker;
      const peers = p2pPool.listPeers();
      const found = peers.find((p) => p.worker.toLowerCase() === String(targetWorker).toLowerCase());
      const requestedModel = body.requested_model || currentModelKey || 'QWEN3_8B_INST_Q4_K_M';
      const expectedClass = body.expected_class || found?.max_class || 'LaptopGpu';
      const observedClass = body.observed_class || found?.max_class || 'LaptopGpu';
      const observedLatencyMs =
        body.observed_latency_ms !== undefined ? Number(body.observed_latency_ms) : 420;
      const maxExpectedLatencyMs =
        body.max_expected_latency_ms !== undefined ? Number(body.max_expected_latency_ms) : 5000;
      const deterministicTokenMatch =
        body.deterministic_token_match !== undefined ? Boolean(body.deterministic_token_match) : true;

      const result = p2pPool.evaluateSpotCheck(targetWorker, {
        requestedModel,
        expectedClass,
        observedClass,
        observedLatencyMs,
        maxExpectedLatencyMs,
        deterministicTokenMatch,
      });
      return sendJson(res, result.status || (result.ok ? 200 : 400), result);
    }

    if (req.method === 'GET' && pathname === '/wallet/wdk') {
      return sendJson(res, 200, {
        ok: true,
        mode: gaslessEnabled
          ? 'tether-wdk-erc4337-gasless'
          : wdkEnabled
            ? 'tether-wdk-bip39'
            : 'anvil-local-cast',
        wdk_enabled: wdkEnabled,
        gasless_enabled: gaslessEnabled,
        gasless_roles: Array.from(GASLESS_ROLES),
        gasless_fail_loud: true,
        zero_eth_required: gaslessEnabled,
        paymaster_mode: gaslessEnabled
          ? ACCOUNTS.GASLESS_CONFIG?.isSponsored
            ? 'sponsored'
            : 'usdt-erc20'
          : 'none',
        chain_name: CHAIN_NAME,
        single_account: Boolean(ACCOUNTS.WDK_SINGLE_ACCOUNT),
        rpc_url: RPC_URL,
        explorer_url: EXPLORER_URL,
        addresses: {
          governance: ROLE_ADDRESSES.governance,
          operator: ROLE_ADDRESSES.operator,
          staker: ROLE_ADDRESSES.staker,
          worker: ROLE_ADDRESSES.worker,
          client: ROLE_ADDRESSES.client,
        },
      });
    }

    if (req.method === 'GET' && pathname === '/workers') {
      return sendJson(res, 200, [readGpuPassport()]);
    }

    if (req.method === 'GET' && pathname === '/balances') {
      const [
        workerVault,
        workerAutoStake,
        totalNetworkStake,
        subscriptionPool,
        workerStaked,
        clientBal,
        workerBal,
        operatorBal,
        stakerBal,
        treasuryBal,
      ] = await Promise.all([
        chainCallUint(ESCROW_ADDR, 'workerVaultBalance(uint256,address)(uint256)', ['1', ROLE_ADDRESSES.worker]),
        chainCallBool(ESCROW_ADDR, 'workerAutoStake(uint256,address)(bool)', ['1', ROLE_ADDRESSES.worker]),
        chainCallUint(ESCROW_ADDR, 'totalNetworkStake(uint256)(uint256)', ['1']),
        readSubscriptionPool(),
        chainCallWorkerStaked(),
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.client]),
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.worker]),
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.operator]),
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.staker]),
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.governance]),
      ]);

      return sendJson(res, 200, {
        ok: true,
        client: clientBal,
        worker: workerBal,
        operator: operatorBal,
        staker: stakerBal,
        treasury: treasuryBal,
        worker_vault: workerVault,
        worker_auto_stake: workerAutoStake,
        worker_staked: workerStaked,
        subscription_pool: subscriptionPool,
        total_network_stake: totalNetworkStake,
        client_addr: ROLE_ADDRESSES.client,
        worker_addr: ROLE_ADDRESSES.worker,
        operator_addr: ROLE_ADDRESSES.operator,
        staker_addr: ROLE_ADDRESSES.staker,
        treasury_addr: ROLE_ADDRESSES.governance,
      });
    }

    if (req.method === 'POST' && (pathname === '/route' || pathname === '/p2p/route')) {
      const body = JSON.parse((await readBody(req)) || '{}');
      const model = body.model_id || body.model || '';
      const exclude_workers = Array.isArray(body.exclude_workers) ? body.exclude_workers : [];
      const antiDowngradeEnabled = clientConfig.isFeatureEnabled('ff_anti_model_downgrade');
      const maxTempC = Number(clientConfig.customOverrides?.console_max_temp_c || 78);

      if (p2pEnabled && (antiDowngradeEnabled || pathname === '/p2p/route')) {
        await syncLocalWorkerIntoPool();
        const meta = CATALOG.find((m) => m.id === model);
        const requiredVramMib = meta ? Math.ceil(meta.vram * 1.15) : 0;

        if (fairRoutingEnabled) {
          const ranked = p2pPool.selectFairWorkerWithFailover(model, {
            requiredVramMib,
            maxTempC,
            excludeWorkers: exclude_workers,
          });
          if (ranked.length === 0) {
            return sendJson(res, 503, {
              routed: false,
              status: 503,
              model,
              routing_algorithm: 'weighted-fair-swrr',
              reason: 'No healthy verified worker meets hardware/model requirements (downgrade prohibited)',
            });
          }
          const winner = ranked[0];
          return sendJson(res, 200, {
            routed: true,
            status: 200,
            model,
            routing_algorithm: 'weighted-fair-swrr',
            worker: winner.worker,
            endpoint: winner.endpoint,
            transport_mode: winner.transport_mode,
            relay_url: winner.relay_url,
            peer_id: winner.peer_id,
            gpu: winner.gpu,
            temp_c: winner.temp_c,
            signature_verified: winner.signature_verified,
            routing_weight: winner.routing_weight,
            weight_breakdown: winner.weight_breakdown,
            failover_candidates: ranked.slice(1).map((c) => ({
              worker: c.worker,
              endpoint: c.endpoint,
              transport_mode: c.transport_mode,
              relay_url: c.relay_url,
              peer_id: c.peer_id,
              gpu: c.gpu,
              temp_c: c.temp_c,
              routing_weight: c.routing_weight,
              weight_breakdown: c.weight_breakdown,
            })),
          });
        }

        const routeRes = p2pPool.routeModel(model, {
          requiredVramMib,
          maxTempC,
          excludeWorkers: exclude_workers,
        });
        return sendJson(res, routeRes.status || (routeRes.routed ? 200 : 503), {
          ...routeRes,
          routing_algorithm: 'legacy-score',
        });
      }

      const w = readGpuPassport();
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
      const { plan_id = 1 } = JSON.parse((await readBody(req)) || '{}');
      const planIdNum = Math.floor(Number(plan_id || 1));
      const plan = await readSubscriptionPlan(planIdNum);
      if (!plan || !plan.active) {
        return sendJson(res, 400, {
          ok: false,
          error: `Subscription plan #${planIdNum} not found or inactive on-chain.`,
        });
      }
      const tx_approve = await chainSend('client', USDT_ADDR, 'approve(address,uint256)', [
        ESCROW_ADDR,
        String(plan.price_usdt_micro),
      ]);
      const tx_subscribe = await chainSend('client', ESCROW_ADDR, 'subscribe(uint256)', [String(plan.id)]);

      // KZ-021b: Free-to-Paid Conversion Attribution Hook (reads signed `magma_free_ref` cookie/header)
      let conversionAttributed = false;
      const freeRefToken = extractFreeRefToken(req);
      if (freeRefToken) {
        const verified = verifyFreeRefCookie(FREE_ROUTING_SECRET, freeRefToken);
        if (verified.valid && Array.isArray(verified.payload.w) && verified.payload.w.length > 0) {
          const workerSubnets = new Map();
          for (const p of p2pPool.listPeers()) {
            if (p.worker) workerSubnets.set(p.worker.toLowerCase(), p.peer_subnet || 'unknown');
          }
          const convRes = freeLedger.recordConversion({
            subscriber: ROLE_ADDRESSES.client,
            subscriberSubnet: deriveIpSubnet(extractClientIp(req)),
            attributedWorkers: verified.payload.w,
            passPriceMicro: plan.price_usdt_micro,
            workerSubnets,
          });
          conversionAttributed = Boolean(convRes?.attributed);
        }
      }

      return sendJson(res, 200, {
        ok: true,
        plan_id: plan.id,
        plan_name: plan.name,
        price_usdt_micro: plan.price_usdt_micro,
        included_cu: plan.included_cu,
        conversion_attributed: conversionAttributed,
        tx_approve,
        tx_subscribe,
      });
    }

    if (req.method === 'POST' && pathname === '/session/open') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const model = body.model_id || body.model || 'GEMMA4_4B_MULTIMODAL_Q4_K_M';
      const planIdNum = Math.floor(Number(body.plan_id || 1));
      const fallbackBudget = Number.isFinite(Number(body.reward_usdt)) && Number(body.reward_usdt) > 0
        ? Math.round(Number(body.reward_usdt))
        : 10000000;

      let plan = null;
      try {
        plan = await readSubscriptionPlan(planIdNum);
      } catch {
        plan = null;
      }
      const effectivePlan = plan && plan.id > 0
        ? plan
        : {
            id: planIdNum >= 1 ? planIdNum : 1,
            name: 'Starter',
            price_usdt_micro: fallbackBudget,
            included_cu: DEFAULT_STARTER_CU,
          };

      const w = readGpuPassport();
      if (clientConfig.isFeatureEnabled('ff_anti_model_downgrade') && !w.eligible_models.includes(model)) {
        return sendJson(res, 503, {
          ok: false,
          model,
          reason: 'Nessun worker idoneo per il modello richiesto (downgrade vietato)',
        });
      }
      const targetLoadModel = QVAC_PRESETS[model] ? model : 'GEMMA4_4B_MULTIMODAL_Q4_K_M';
      await ensureModelLoaded(targetLoadModel);

      const taskId = await chainCallUint(ESCROW_ADDR, 'nextTaskId()(uint256)');
      const specHash = chainKeccak(`magma:console:${model}:plan:${effectivePlan.id}:${Date.now()}`);
      const tx_dispatch = await chainSend(
        'operator',
        ESCROW_ADDR,
        'dispatchSubscriptionTask(uint256,bytes32,uint256,uint64)',
        ['1', specHash, String(effectivePlan.price_usdt_micro), '3600']
      );
      const tx_claim = await chainSend('worker', ESCROW_ADDR, 'claimTask(uint256)', [String(taskId)]);
      const sessionKey = String(taskId);
      transcripts.set(sessionKey, '');
      sessionCuUsage.set(sessionKey, { consumedCu: 0, totalTokens: 0 });
      sessionPlanMeta.set(sessionKey, {
        maxCu: effectivePlan.included_cu,
        maxBudgetMicro: effectivePlan.price_usdt_micro,
        planId: effectivePlan.id,
        planName: effectivePlan.name,
      });
      return sendJson(res, 200, {
        ok: true,
        task_id: taskId,
        model,
        plan_id: effectivePlan.id,
        plan_name: effectivePlan.name,
        included_cu: effectivePlan.included_cu,
        price_usdt_micro: effectivePlan.price_usdt_micro,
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

      p2pPool.incrementWorkerLoad(ROLE_ADDRESSES.worker, 1);
      try {
        await loadQvacSdk();
        const run = qvacSdk.completion({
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
          tokensPerCu: TOKENS_PER_CU,
        });

        const sessionKey = String(task_id);
        const prev = transcripts.get(sessionKey) || '';
        transcripts.set(sessionKey, `${prev}U:${prompt}\nA:${content}\n`);

        const planMeta = sessionPlanMeta.get(sessionKey) || {
          maxCu: DEFAULT_STARTER_CU,
          maxBudgetMicro: 10000000,
          planId: 1,
          planName: 'Starter',
        };
        const sessionMaxCu = Math.max(1, Number(planMeta.maxCu || DEFAULT_STARTER_CU));

        const usage = sessionCuUsage.get(sessionKey) || { consumedCu: 0, totalTokens: 0 };
        usage.consumedCu += cu_cost;
        usage.totalTokens += total_tokens;
        sessionCuUsage.set(sessionKey, usage);
        const session_consumed_cu = usage.consumedCu;
        const session_remaining_cu = Math.max(0, sessionMaxCu - session_consumed_cu);

        const gpu_temp_c = readGpuPassport().temp_c;

        writeEvent({
          type: 'done',
          model: meta ? (meta.name.en || currentModelKey) : currentModelKey,
          thinking_enabled: supportsThinking && effectiveThinking,
          prompt_tokens: pt,
          completion_tokens: ct,
          total_tokens,
          cu_cost,
          tokens_per_cu: TOKENS_PER_CU,
          session_max_cu: sessionMaxCu,
          session_consumed_cu,
          session_remaining_cu,
          elapsed_ms,
          tok_per_sec: Number(tokPerSec.toFixed(1)),
          gpu_temp_c,
        });
        res.end();
        return;
      } finally {
        p2pPool.incrementWorkerLoad(ROLE_ADDRESSES.worker, -1);
      }
    }

    if (req.method === 'POST' && pathname === '/session/close') {
      const { task_id } = JSON.parse((await readBody(req)) || '{}');
      const sessionKey = String(task_id);
      const text = transcripts.get(sessionKey) || `magma-session-${task_id}`;
      const result_hash = chainKeccak(text);

      // Metering CU autoritativo lato server (ignora qualsiasi consumed_cu inviato dal browser)
      const usage = sessionCuUsage.get(sessionKey);
      const planMeta = sessionPlanMeta.get(sessionKey) || {
        maxCu: DEFAULT_STARTER_CU,
        maxBudgetMicro: 10000000,
        planId: 1,
        planName: 'Starter',
      };
      const maxCu = Math.max(1, Number(planMeta.maxCu || DEFAULT_STARTER_CU));
      const maxBudgetMicro = Math.max(1, Number(planMeta.maxBudgetMicro || 10000000));

      const authoritativeCu = usage ? usage.consumedCu : 0;
      const cuUsed = Math.max(1, Math.min(maxCu, Math.round(authoritativeCu)));

      const proRataEnabled = clientConfig.isFeatureEnabled('ff_pro_rata_cu_settlement');
      // Pro-rata dinamico sul listino attivo: (maxBudgetMicro * cuUsed) / maxCu, clamped [1, maxBudgetMicro]
      const proRataMicro = Math.max(1, Math.min(maxBudgetMicro, Math.round((maxBudgetMicro * cuUsed) / maxCu)));
      const settledMicroUsdt = proRataEnabled ? proRataMicro : maxBudgetMicro;

      const tx_submit = await chainSend('worker', ESCROW_ADDR, 'submitResult(uint256,bytes32)', [
        String(task_id),
        result_hash,
      ]);
      const tx_settle = proRataEnabled
        ? await chainSend(
            'operator',
            ESCROW_ADDR,
            'verifyAndSettleProRata(uint256,uint256)',
            [String(task_id), String(settledMicroUsdt)]
          )
        : await chainSend(
            'operator',
            ESCROW_ADDR,
            'verifyAndSettle(uint256)',
            [String(task_id)]
          );

      totalEpochCuWorked += cuUsed;
      transcripts.delete(sessionKey);
      sessionCuUsage.delete(sessionKey);
      sessionPlanMeta.delete(sessionKey);

      return sendJson(res, 200, {
        settled: true,
        task_id,
        plan_id: planMeta.planId,
        plan_name: planMeta.planName,
        consumed_cu: cuUsed,
        max_cu: maxCu,
        max_budget_micro: maxBudgetMicro,
        pro_rata_micro_usdt: settledMicroUsdt,
        settlement_mode: proRataEnabled ? 'pro_rata' : 'full',
        result_hash,
        tx_submit,
        tx_settle,
      });
    }

    if (req.method === 'GET' && pathname === '/stake/info') {
      const [
        stakerUsdtBalance,
        stakerPos,
        unbonding,
        pendingRewards,
        totalNetworkStake,
        subscriptionPool,
      ] = await Promise.all([
        chainCallUint(USDT_ADDR, 'balanceOf(address)(uint256)', [ROLE_ADDRESSES.staker]),
        chainCallStakerPosition(ROLE_ADDRESSES.staker),
        chainCallUnbondingSummary(ROLE_ADDRESSES.staker),
        chainCallUint(ESCROW_ADDR, 'pendingStakerRewards(uint256,address)(uint256)', ['1', ROLE_ADDRESSES.staker]),
        chainCallUint(ESCROW_ADDR, 'totalNetworkStake(uint256)(uint256)', ['1']),
        readSubscriptionPool(),
      ]);

      return sendJson(res, 200, {
        ok: true,
        staker_addr: ROLE_ADDRESSES.staker,
        staker_usdt_balance: stakerUsdtBalance,
        delegated_stake: stakerPos.shares,
        unbonding_amount: unbonding.unbondingAmount,
        unbonding_unlock_at: unbonding.unbondingUnlockAt,
        unbonding_requests: unbonding.requests,
        pending_rewards: pendingRewards,
        total_network_stake: totalNetworkStake,
        subscription_pool: subscriptionPool,
      });
    }

    if (req.method === 'POST' && pathname === '/stake/delegate') {
      const { amount_usdt = 100 } = JSON.parse((await readBody(req)) || '{}');
      const parsed = Number(amount_usdt);
      const clampedUsdt = Number.isFinite(parsed) ? Math.max(1, Math.min(100000, parsed)) : 100;
      const amountMicro = Math.round(clampedUsdt * 1_000_000);
      const tx_approve = await chainSend('staker', USDT_ADDR, 'approve(address,uint256)', [
        ESCROW_ADDR,
        String(amountMicro),
      ]);
      const tx_delegate = await chainSend('staker', ESCROW_ADDR, 'delegateStake(uint256,uint256)', [
        '1',
        String(amountMicro),
      ]);
      return sendJson(res, 200, {
        ok: true,
        amount_micro: amountMicro,
        tx_approve,
        tx_delegate,
      });
    }

    if (req.method === 'POST' && pathname === '/stake/claim') {
      const tx = await chainSend('staker', ESCROW_ADDR, 'claimStakerRewards(uint256)', ['1']);
      return sendJson(res, 200, { ok: true, tx });
    }

    if (req.method === 'POST' && pathname === '/stake/unbond') {
      const { amount_usdt = 50 } = JSON.parse((await readBody(req)) || '{}');
      const parsed = Number(amount_usdt);
      const clampedUsdt = Number.isFinite(parsed) ? Math.max(1, Math.min(100000, parsed)) : 50;
      const amountMicro = Math.round(clampedUsdt * 1_000_000);
      const tx = await chainSend('staker', ESCROW_ADDR, 'requestUnbonding(uint256,uint256)', [
        '1',
        String(amountMicro),
      ]);
      return sendJson(res, 200, { ok: true, amount_micro: amountMicro, tx });
    }

    if (req.method === 'POST' && pathname === '/stake/withdraw') {
      const body = JSON.parse((await readBody(req)) || '{}');
      let requestIndex = body.request_index;
      if (requestIndex === undefined || requestIndex === null) {
        const unbonding = await chainCallUnbondingSummary(ROLE_ADDRESSES.staker);
        const nowSec = Math.floor(Date.now() / 1000);
        const unclaimed = unbonding.requests.filter((r) => !r.claimed && r.shares > 0);
        if (unclaimed.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'Nessuna richiesta di unbonding disponibile per il prelievo.' });
        }
        const unlocked = unclaimed.find((r) => r.unlock_time <= nowSec);
        requestIndex = (unlocked || unclaimed[0]).index;
      }
      const tx = await chainSend('staker', ESCROW_ADDR, 'withdrawUnbonded(uint256,uint256)', [
        '1',
        String(requestIndex),
      ]);
      return sendJson(res, 200, { ok: true, request_index: Number(requestIndex), tx });
    }

    if (req.method === 'POST' && pathname === '/worker/redeem') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const tx = await chainSend('worker', ESCROW_ADDR, 'redeemWorkerEarnings(uint256)', ['1']);
      return sendJson(res, 200, { ok: true, tx });
    }

    if (req.method === 'POST' && pathname === '/worker/restake') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const vault = await chainCallUint(ESCROW_ADDR, 'workerVaultBalance(uint256,address)(uint256)', ['1', ROLE_ADDRESSES.worker]);
      if (vault <= 0) return sendJson(res, 400, { ok: false, error: 'Nessun saldo nel Worker Vault da mettere in staking.' });
      const tx = await chainSend('worker', ESCROW_ADDR, 'restakeWorkerEarnings(uint256,uint256)', ['1', String(vault)]);
      return sendJson(res, 200, { ok: true, amount: vault, tx });
    }

    if (req.method === 'POST' && pathname === '/worker/autostake') {
      if (!clientConfig.isFeatureEnabled('ff_worker_vault_autostake')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_worker_vault_autostake' });
      }
      const { enabled = false } = JSON.parse((await readBody(req)) || '{}');
      const tx = await chainSend('worker', ESCROW_ADDR, 'setWorkerAutoStake(uint256,bool)', ['1', Boolean(enabled)]);
      return sendJson(res, 200, { ok: true, enabled, tx });
    }

    if (req.method === 'POST' && pathname === '/epoch/breakage') {
      if (!clientConfig.isFeatureEnabled('ff_epoch_breakage_40_30_27_3')) {
        return sendJson(res, 403, { ok: false, error: 'Feature disabled: ff_epoch_breakage_40_30_27_3' });
      }
      const pool = await readSubscriptionPool();
      if (pool <= 0) {
        return sendJson(res, 400, { ok: false, error: 'Nessun breakage residuo nel subscriptionPool.' });
      }
      const weight = Math.max(1, totalEpochCuWorked);
      const tx = await chainSend(
        'operator',
        ESCROW_ADDR,
        'settleEpochBreakage(uint256,uint256,address[],uint256[])',
        ['1', String(pool), [ROLE_ADDRESSES.worker], [String(weight)]]
      );
      totalEpochCuWorked = 0;
      try { await chainSend('operator', ESCROW_ADDR, 'claimOperatorRewards(uint256)', ['1']); } catch {}
      try { await chainSend('staker', ESCROW_ADDR, 'claimStakerRewards(uint256)', ['1']); } catch {}
      try { await chainSend('gov', ESCROW_ADDR, 'withdrawProtocolFees()', []); } catch {}
      return sendJson(res, 200, { ok: true, breakage_settled: pool, tx });
    }

    if (req.method === 'POST' && pathname === '/claim-all') {
      try { await chainSend('operator', ESCROW_ADDR, 'claimOperatorRewards(uint256)', ['1']); } catch {}
      try { await chainSend('staker', ESCROW_ADDR, 'claimStakerRewards(uint256)', ['1']); } catch {}
      try { await chainSend('gov', ESCROW_ADDR, 'withdrawProtocolFees()', []); } catch {}
      return sendJson(res, 200, { ok: true });
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    const safeErrMsg = sanitizeSecretText(err?.message || String(err));
    const httpStatus = Number.isInteger(err?.httpStatus) ? err.httpStatus : 500;
    console.error('[MAGMA-CONSOLE] Errore:', safeErrMsg);
    if (!res.headersSent) {
      sendJson(res, httpStatus, { ok: false, error: safeErrMsg });
    } else {
      res.write(JSON.stringify({ type: 'error', error: safeErrMsg }) + '\n');
      res.end();
    }
  }
});

server.on('upgrade', (req, socket, head) => {
  try {
    const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (reqUrl.pathname === '/p2p/worker-stream') {
      if (!p2pEnabled) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      reverseWorkerHub.handleUpgrade(req, socket, head, extractClientIp(req));
      return;
    }
  } catch {}
  socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  socket.destroy();
});

let uptimeStipendTimer = null;
if (UPTIME_STIPEND_ENABLED) {
  uptimeStipendTimer = setInterval(() => {
    runVerifiedUptimeSpotChecks().catch((err) => {
      console.error('[MAGMA-STIPEND] Scheduled spot-check error:', sanitizeSecretText(err?.message || err));
    });
  }, uptimeStipendLedger.intervalSecs * 1000);
  if (typeof uptimeStipendTimer.unref === 'function') uptimeStipendTimer.unref();
}

async function shutdown() {
  if (uptimeStipendTimer) clearInterval(uptimeStipendTimer);
  reverseWorkerHub.close();
  server.close();
  if (modelId && qvacSdk) { try { await qvacSdk.unloadModel({ modelId, clearStorage: false }); } catch {} }
  if (qvacSdk) { try { await qvacSdk.close(); } catch {} }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

process.on('unhandledRejection', (reason) => {
  const msg = sanitizeSecretText(reason?.message || String(reason));
  console.error('[MAGMA-CONSOLE] UnhandledRejection intercettata (server mantenuto attivo):', msg);
});

await initQvac();
await syncLocalWorkerIntoPool();
server.listen(PORT, BIND_HOST, () => {
  console.log(`==================================================================`);
  console.log(`  MAGMA CONSOLE ONLINE -> http://${BIND_HOST}:${PORT}`);
  console.log(`  Profilo CMDB   : ${clientConfig.profileName} (${clientConfig.deployedVersion})`);
  console.log(`  Cloud Pilot    : demo=${PUBLIC_DEMO_MODE} | no_local_gpu=${NO_LOCAL_GPU} | cors=${CORS_ORIGINS.length} origins`);
  console.log(
    `  Wallet Mode    : ${
      gaslessEnabled
        ? `Tether WDK ERC-4337 Gasless (0 ETH • ${ACCOUNTS.GASLESS_CONFIG?.isSponsored ? 'Sponsored' : 'USDt Paymaster'})`
        : wdkEnabled
          ? 'Tether WDK BIP-39'
          : 'Anvil Local Cast'
    }`
  );
  console.log(`  Modello attivo : ${NO_LOCAL_GPU ? 'remote-worker-dispatch' : currentModelKey}`);
  console.log(`  EVM RPC        : ${RPC_URL}`);
  if (EXPLORER_URL) console.log(`  Explorer       : ${EXPLORER_URL}`);
  console.log(`==================================================================`);
});
