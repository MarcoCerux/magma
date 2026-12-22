/**
 * Magma Console Configuration, Feature Flag & Secret Loader
 * Pure, GPU-independent ESM module for fail-fast runtime config validation
 * and authoritative server-side Compute Unit (CU) metering.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { validateGaslessConfig } from './wdk-gasless.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MATRIX_PATH = path.resolve(__dirname, '..', 'workspace', 'CLIENT_CONFIG_MATRIX.yaml');

export const REQUIRED_RUNTIME_ACCOUNT_VARS = Object.freeze([
  'MAGMA_RPC_URL',
  'MAGMA_USDT_ADDR',
  'MAGMA_ESCROW_ADDR',
  'MAGMA_GOV_ADDR',
  'MAGMA_GOV_PK',
  'MAGMA_OPERATOR_ADDR',
  'MAGMA_OPERATOR_PK',
  'MAGMA_STAKER_ADDR',
  'MAGMA_STAKER_PK',
  'MAGMA_WORKER_ADDR',
  'MAGMA_WORKER_PK',
  'MAGMA_CLIENT_ADDR',
  'MAGMA_CLIENT_PK',
]);

export const REQUIRED_WDK_RUNTIME_VARS = Object.freeze([
  'MAGMA_RPC_URL',
  'MAGMA_USDT_ADDR',
  'MAGMA_ESCROW_ADDR',
  'MAGMA_WDK_SEED_PHRASE',
]);

/**
 * Resolves the active `.env` file path: uses `MAGMA_ENV_FILE` if provided
 * (e.g. `.env.sepolia`), otherwise defaults to `.env` in `rootDir`.
 */
export function resolveEnvFilePath(rootDir, env = process.env) {
  const custom = env && typeof env.MAGMA_ENV_FILE === 'string' ? env.MAGMA_ENV_FILE.trim() : '';
  if (custom) {
    return path.isAbsolute(custom) ? custom : path.join(rootDir, custom);
  }
  return path.join(rootDir, '.env');
}

/**
 * Parse a single .env value (supports double quotes, single quotes, and unquoted inline `#` comments).
 */
function parseEnvValue(rawValue) {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    let result = '';
    let closed = false;
    for (let i = 1; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (quote === '"' && ch === '\\' && i + 1 < trimmed.length) {
        const next = trimmed[i + 1];
        if (next === 'n') result += '\n';
        else if (next === 'r') result += '\r';
        else if (next === 't') result += '\t';
        else result += next;
        i += 1;
        continue;
      }
      if (ch === quote) {
        closed = true;
        break;
      }
      result += ch;
    }
    return closed ? result : trimmed.slice(1);
  }

  // Unquoted value: strip inline comment preceded by whitespace
  const commentIdx = trimmed.search(/\s+#/);
  return (commentIdx >= 0 ? trimmed.slice(0, commentIdx) : trimmed).trim();
}

/**
 * Zero-dependency `.env` loader.
 * Does NOT overwrite variables already present in `targetEnv` (defaults to `process.env`).
 * Never returns or logs secret values.
 */
export function loadDotEnv(envPath, targetEnv = process.env) {
  if (!envPath || !fs.existsSync(envPath)) {
    return { loaded: false, loadedKeys: [] };
  }

  const content = fs.readFileSync(envPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const loadedKeys = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = normalized.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = normalized.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    if (Object.prototype.hasOwnProperty.call(targetEnv, key) && targetEnv[key] !== undefined) {
      continue;
    }

    const value = parseEnvValue(normalized.slice(eqIdx + 1));
    targetEnv[key] = value;
    loadedKeys.push(key);
  }

  return { loaded: true, loadedKeys };
}

/**
 * Loads client profile and feature flags from `workspace/CLIENT_CONFIG_MATRIX.yaml`.
 * Fails fast if the requested profile does not exist in `clients`.
 */
export function loadClientConfig({ matrixPath = DEFAULT_MATRIX_PATH, profileName } = {}) {
  const selectedProfile = (profileName || process.env.MAGMA_CLIENT_PROFILE || 'internal-staging').trim();

  if (!fs.existsSync(matrixPath)) {
    throw new Error(`Client configuration matrix not found at: ${matrixPath}`);
  }

  const rawYaml = fs.readFileSync(matrixPath, 'utf8');
  const parsed = yaml.load(rawYaml);

  if (!parsed || typeof parsed !== 'object' || !parsed.clients || typeof parsed.clients !== 'object') {
    throw new Error(`Invalid CLIENT_CONFIG_MATRIX.yaml: missing 'clients' section.`);
  }

  if (!Object.prototype.hasOwnProperty.call(parsed.clients, selectedProfile) || !parsed.clients[selectedProfile]) {
    const available = Object.keys(parsed.clients).join(', ') || '(none)';
    throw new Error(
      `Unknown MAGMA_CLIENT_PROFILE '${selectedProfile}' in CLIENT_CONFIG_MATRIX.yaml. Available profiles: ${available}`
    );
  }

  const profile = parsed.clients[selectedProfile];
  const registry =
    parsed.feature_flag_registry && typeof parsed.feature_flag_registry === 'object'
      ? parsed.feature_flag_registry
      : {};

  const deployedVersion = String(profile.deployed_version || 'unknown');
  const activeFlags = Array.isArray(profile.active_feature_flags)
    ? profile.active_feature_flags.map(String)
    : [];
  const disabledFlags = Array.isArray(profile.disabled_feature_flags)
    ? profile.disabled_feature_flags.map(String)
    : [];
  const customOverrides =
    profile.custom_overrides && typeof profile.custom_overrides === 'object'
      ? { ...profile.custom_overrides }
      : {};

  const activeSet = new Set(activeFlags);
  const disabledSet = new Set(disabledFlags);

  function isFeatureEnabled(flagName) {
    if (!flagName || typeof flagName !== 'string') return false;
    if (disabledSet.has(flagName)) return false;
    if (activeSet.has('all_experimental_features') || activeSet.has(flagName)) return true;
    return Boolean(registry[flagName]?.default_enabled ?? false);
  }

  return {
    profileName: selectedProfile,
    deployedVersion,
    activeFlags: [...activeFlags],
    disabledFlags: [...disabledFlags],
    customOverrides,
    isFeatureEnabled,
  };
}

/**
 * Validates and loads all required EVM RPC, contract address, and signer variables fail-fast.
 * - When `wdkEnabled` is `true` (`ff_real_wdk_wallet`), validates Tether WDK BIP-39 variables
 *   (`MAGMA_RPC_URL`, `MAGMA_USDT_ADDR`, `MAGMA_ESCROW_ADDR`, `MAGMA_WDK_SEED_PHRASE`).
 * - When `gaslessEnabled` is ALSO `true` (`ff_wdk_gasless_usdt`), validates ERC-4337 bundler/paymaster
 *   variables fail-fast via `validateGaslessConfig(env)` and populates `GASLESS_CONFIG`.
 * - When `wdkEnabled` is `false`, validates the 13 local Anvil role variables.
 * Error messages ONLY list missing variable names — NEVER values, seed phrases, API keys, or private keys.
 */
export function loadRuntimeAccounts(env = process.env, { wdkEnabled = false, gaslessEnabled = false } = {}) {
  const explorerUrl =
    env && typeof env.MAGMA_EXPLORER_URL === 'string'
      ? env.MAGMA_EXPLORER_URL.trim().replace(/\/+$/, '')
      : '';

  if (wdkEnabled) {
    const missing = [];
    for (const key of REQUIRED_WDK_RUNTIME_VARS) {
      const val = env ? env[key] : undefined;
      if (typeof val !== 'string' || val.trim() === '') {
        missing.push(key);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `Missing required Magma Tether WDK environment variable(s): ${missing.join(', ')}. ` +
          `Generate .env.sepolia via qvac-runtime/wdk-keygen.mjs (see .env.example).`
      );
    }

    const activeGasless = Boolean(gaslessEnabled);
    const gaslessConfig = activeGasless ? validateGaslessConfig(env) : null;

    const singleAccount = ['true', '1', 'yes'].includes(
      String(env.MAGMA_WDK_SINGLE_ACCOUNT || '').trim().toLowerCase()
    );

    const chainName =
      gaslessConfig?.chainName ||
      (typeof env.MAGMA_CHAIN_NAME === 'string' && env.MAGMA_CHAIN_NAME.trim()) ||
      (explorerUrl.includes('arbiscan')
        ? 'Arbitrum Sepolia'
        : explorerUrl.includes('sepolia')
          ? 'Ethereum Sepolia'
          : 'EVM');

    return {
      mode: activeGasless ? 'tether-wdk-erc4337-gasless' : 'tether-wdk-bip39',
      wdkEnabled: true,
      GASLESS_ENABLED: activeGasless,
      GASLESS_CONFIG: gaslessConfig,
      CHAIN_NAME: chainName,
      RPC_URL: env.MAGMA_RPC_URL.trim(),
      USDT_ADDR: env.MAGMA_USDT_ADDR.trim(),
      ESCROW_ADDR: env.MAGMA_ESCROW_ADDR.trim(),
      EXPLORER_URL: explorerUrl,
      WDK_SEED_PHRASE: env.MAGMA_WDK_SEED_PHRASE.trim(),
      WDK_SINGLE_ACCOUNT: singleAccount,
      ROLE_INDICES: singleAccount
        ? { gov: 0, operator: 0, staker: 0, worker: 0, client: 0 }
        : { gov: 0, operator: 1, staker: 2, worker: 3, client: 4 },
    };
  }

  const missing = [];
  for (const key of REQUIRED_RUNTIME_ACCOUNT_VARS) {
    const val = env ? env[key] : undefined;
    if (typeof val !== 'string' || val.trim() === '') {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required Magma runtime environment variable(s): ${missing.join(', ')}. ` +
        `Configure them in .env (see .env.example) or via scripts/start-magma.ps1.`
    );
  }

  return {
    mode: 'anvil-local-cast',
    wdkEnabled: false,
    GASLESS_ENABLED: false,
    GASLESS_CONFIG: null,
    CHAIN_NAME: 'Anvil Local',
    RPC_URL: env.MAGMA_RPC_URL.trim(),
    USDT_ADDR: env.MAGMA_USDT_ADDR.trim(),
    ESCROW_ADDR: env.MAGMA_ESCROW_ADDR.trim(),
    EXPLORER_URL: explorerUrl,
    WDK_SINGLE_ACCOUNT: false,
    GOV_ADDR: env.MAGMA_GOV_ADDR.trim(),
    GOV_PK: env.MAGMA_GOV_PK.trim(),
    OPERATOR_ADDR: env.MAGMA_OPERATOR_ADDR.trim(),
    OPERATOR_PK: env.MAGMA_OPERATOR_PK.trim(),
    STAKER_ADDR: env.MAGMA_STAKER_ADDR.trim(),
    STAKER_PK: env.MAGMA_STAKER_PK.trim(),
    WORKER_ADDR: env.MAGMA_WORKER_ADDR.trim(),
    WORKER_PK: env.MAGMA_WORKER_PK.trim(),
    CLIENT_ADDR: env.MAGMA_CLIENT_ADDR.trim(),
    CLIENT_PK: env.MAGMA_CLIENT_PK.trim(),
  };
}

export const DEFAULT_MICRO_USDT_PER_CU = 50;
export const DEFAULT_STARTER_CU = 200_000;

/**
 * Resolves the calibrated micro-USDt per Compute Unit rate (Opzione 1A default: 50 µUSDt/CU = $0.05/1k CU).
 */
export function getMicroUsdtPerCu(clientConfig) {
  const raw = Number(clientConfig?.customOverrides?.micro_usdt_per_cu);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MICRO_USDT_PER_CU;
}

/**
 * Resolves the default Starter Pass CU quota (Opzione 1A default: 200,000 CU for 10 USDt).
 */
export function getDefaultStarterCu(clientConfig) {
  const raw = Number(clientConfig?.customOverrides?.default_starter_cu);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : DEFAULT_STARTER_CU;
}

/**
 * Deterministic server-side Compute Unit (CU) metering.
 * Calibrated to 1 CU = `tokensPerCu` weighted token-equivalents (default 1,000).
 * weight = (workload === 'code' ? 5 : 1)
 * weightedTokens = Math.max(1, totalTokens) * weight * Math.max(1, modelMult)
 * cuCost = Math.max(1, Math.ceil(weightedTokens / tokensPerCu))
 */
export function computeAuthoritativeCu({ totalTokens, workload = 'chat', modelMult = 1, tokensPerCu = 1000 } = {}) {
  const weight = workload === 'code' ? 5 : 1;
  const parsedTokens = Number(totalTokens || 1);
  const parsedMult = Number(modelMult || 1);
  const safeTokens = Number.isFinite(parsedTokens) ? Math.max(1, parsedTokens) : 1;
  const safeMult = Number.isFinite(parsedMult) ? Math.max(1, parsedMult) : 1;
  const parsedTokensPerCu = Number(tokensPerCu);
  const safeTokensPerCu =
    Number.isFinite(parsedTokensPerCu) && parsedTokensPerCu > 0 ? parsedTokensPerCu : 1000;
  const weightedTokens = safeTokens * weight * safeMult;
  return Math.max(1, Math.ceil(weightedTokens / safeTokensPerCu));
}

/**
 * Pure role-surface access guard for Role-Separated Web Surfaces (`ff_role_separated_surfaces`).
 * - Empty header or `'all'` is allowed for backwards-compatible CLI/direct tests.
 * - Read-only shared routes (`/health`, `/models`, `/plans`, `/workers`, `/balances`, `/wallet/wdk`, `/locales/`, `/`)
 *   are always allowed.
 * - Role-mutating/role-scoped routes enforce strict surface isolation.
 */
export function checkSurfaceAccess(surfaceHeader, pathname) {
  const surface = String(surfaceHeader || '').trim().toLowerCase();
  if (!surface || surface === 'all') {
    return { allowed: true };
  }

  const p = String(pathname || '/');

  if (
    p === '/' ||
    p === '/index.html' ||
    p === '/health' ||
    p === '/public/info' ||
    p === '/models' ||
    p === '/plans' ||
    p === '/workers' ||
    p === '/balances' ||
    p === '/wallet/wdk' ||
    p === '/p2p/peers' ||
    p === '/p2p/workers' ||
    p === '/updater/status' ||
    p.startsWith('/locales/')
  ) {
    return { allowed: true };
  }

  if (p === '/updater/verify') {
    if (surface !== 'worker' && surface !== 'operator') {
      return {
        allowed: false,
        expectedSurface: 'worker|operator',
        reason: 'Role isolation: endpoint restricted to surface [worker|operator]',
      };
    }
    return { allowed: true };
  }

  let expectedSurface = null;
  if (
    p === '/subscribe' ||
    p === '/route' ||
    p.startsWith('/session/') ||
    p === '/free/status' ||
    p === '/free/chat/stream' ||
    p === '/v1/models' ||
    p === '/v1/chat/completions' ||
    p === '/mcp'
  ) {
    expectedSurface = 'app';
  } else if (p.startsWith('/stake/')) {
    expectedSurface = 'stake';
  } else if (p.startsWith('/worker/') || p === '/p2p/heartbeat') {
    expectedSurface = 'worker';
  } else if (
    p === '/epoch/breakage' ||
    p === '/p2p/spot-check' ||
    p === '/operator/invites' ||
    p === '/operator/settings' ||
    p === '/operator/workers/approve' ||
    p === '/operator/workers/reject' ||
    p === '/operator/workers/revoke' ||
    p === '/operator/stipend' ||
    p === '/operator/stipend/check-now' ||
    p === '/operator/stipend/mark-paid' ||
    p === '/operator/stipend/enroll' ||
    p.startsWith('/operator/plans/') ||
    p.startsWith('/operator/free-tier/')
  ) {
    expectedSurface = 'operator';
  }

  if (expectedSurface && surface !== expectedSurface) {
    return {
      allowed: false,
      expectedSurface,
      reason: `Role isolation: endpoint restricted to surface [${expectedSurface}]`,
    };
  }

  return { allowed: true };
}

export const DEFAULT_CORS_ORIGINS = Object.freeze([
  'https://marcocerux.github.io',
  'https://magmafoundry.org',
  'https://www.magmafoundry.org',
  'http://127.0.0.1:7710',
  'http://localhost:7710',
]);

/**
 * Parses `MAGMA_CORS_ORIGINS` CSV into an explicit allowlist.
 * Never permits wildcard `*` origins.
 */
export function parseCorsOrigins(csvValue) {
  if (typeof csvValue !== 'string' || !csvValue.trim()) {
    return [...DEFAULT_CORS_ORIGINS];
  }
  const parsed = csvValue
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o && o !== '*' && /^https?:\/\/[^/\s]+$/i.test(o));
  return parsed.length > 0 ? parsed : [...DEFAULT_CORS_ORIGINS];
}

/**
 * Builds strict CORS response headers.
 * Only sets `Access-Control-Allow-Origin` when `originHeader` is an exact match
 * in `allowedOrigins` (never reflects arbitrary origins, never emits `*`).
 */
export function buildCorsHeaders(originHeader, allowedOrigins = DEFAULT_CORS_ORIGINS) {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Magma-Free-Ref, X-Magma-Surface, X-Magma-Worker-Token',
    'Access-Control-Expose-Headers':
      'X-Magma-Task-Id, X-Magma-Model-Class, X-Magma-Thinking-Mode, X-Magma-CU-Used, X-Magma-Estimated-USDt, X-Magma-Anti-Downgrade, X-Magma-Free-Ref, X-Magma-Worker-Gpu, X-Magma-Worker-Temp',
  };

  const reqOrigin = typeof originHeader === 'string' ? originHeader.trim().replace(/\/+$/, '') : '';
  if (!reqOrigin || reqOrigin === '*') {
    return headers;
  }

  const list = Array.isArray(allowedOrigins) ? allowedOrigins : DEFAULT_CORS_ORIGINS;
  const matched = list.find((allowed) => String(allowed).trim().replace(/\/+$/, '').toLowerCase() === reqOrigin.toLowerCase());
  if (matched) {
    headers['Access-Control-Allow-Origin'] = reqOrigin;
  }

  return headers;
}

/**
 * Constant-time token comparison using SHA-256 + `crypto.timingSafeEqual`.
 * Fail-closed: returns `false` if either provided or expected token is empty.
 */
export function timingSafeTokenEqual(provided, expected) {
  const a = typeof provided === 'string' ? provided.trim() : '';
  const b = typeof expected === 'string' ? expected.trim() : '';
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Fail-closed Public Demo Security Guard (`MAGMA_PUBLIC_DEMO_MODE=true`).
 * - When `publicDemoMode` is false, all routes behave identically to local mode.
 * - When `publicDemoMode` is true, only explicitly allowlisted public demo endpoints
 *   are accessible without admin Bearer auth. All mutating/wallet/operator/worker/staker
 *   routes require `Authorization: Bearer <MAGMA_ADMIN_TOKEN>` validated via `timingSafeTokenEqual`.
 *   If `adminToken` is empty, protected routes ALWAYS return 403 (fail-closed).
 */
export function checkPublicDemoAccess({
  method = 'GET',
  pathname = '/',
  authHeader = '',
  publicDemoMode = false,
  adminToken = '',
} = {}) {
  if (!publicDemoMode) {
    return { allowed: true };
  }

  const m = String(method || 'GET').toUpperCase();
  const p = String(pathname || '/');

  if (m === 'OPTIONS') {
    return { allowed: true };
  }

  const isPublicGet =
    m === 'GET' &&
    (p === '/' ||
      p === '/index.html' ||
      p === '/app' ||
      p === '/health' ||
      p === '/public/info' ||
      p === '/free/status' ||
      p === '/v1/models' ||
      p === '/p2p/workers' ||
      p.startsWith('/locales/'));

  const isPublicPost =
    m === 'POST' &&
    (p === '/free/chat/stream' ||
      p === '/v1/chat/completions' ||
      p === '/mcp' ||
      p === '/p2p/heartbeat');

  if (isPublicGet || isPublicPost) {
    return { allowed: true, publicRoute: true };
  }

  const rawAuth = typeof authHeader === 'string' ? authHeader.trim() : '';
  const bearerMatch = rawAuth.match(/^Bearer\s+(.+)$/i);
  const providedToken = bearerMatch ? bearerMatch[1].trim() : '';

  if (adminToken && providedToken && timingSafeTokenEqual(providedToken, adminToken)) {
    return { allowed: true, adminAuthenticated: true };
  }

  return {
    allowed: false,
    status: 403,
    error: 'Blocked in public demo mode (admin token required)',
  };
}
