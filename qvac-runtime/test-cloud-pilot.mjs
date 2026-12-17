/**
 * KZ-024 Cloud Pilot Security, CORS & Worker Unit Tests (Pure ESM, Zero-GPU)
 *
 * Verifies:
 *  1. Strict CORS allowlist (exact match, no arbitrary reflection, no `*`, OPTIONS 204 preflight)
 *  2. Fail-closed Public Demo Mode guard (`MAGMA_PUBLIC_DEMO_MODE=true` + timing-safe Bearer token)
 *  3. Timing-safe `X-Magma-Worker-Token` validation
 *  4. Standalone worker VRAM headroom (+15%) & thermal guard helpers (`magma-qvac-worker.mjs`)
 *  5. Syntax verification (`node --check`) on `magma-console-server.mjs` and `magma-qvac-worker.mjs`
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_CORS_ORIGINS,
  buildCorsHeaders,
  checkPublicDemoAccess,
  parseCorsOrigins,
  timingSafeTokenEqual,
} from './config-loader.mjs';
import { computeEligibleModelsForVram } from './magma-qvac-worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 1. CORS Allowlist Unit Tests
// ---------------------------------------------------------------------------
const defaultOrigins = parseCorsOrigins('');
assert.deepEqual(defaultOrigins, [...DEFAULT_CORS_ORIGINS]);
assert.ok(defaultOrigins.includes('https://marcocerux.github.io'));

// Wildcards must be stripped / never accepted
const sanitizedCsv = parseCorsOrigins('*, https://marcocerux.github.io/, https://pilot.example.com/');
assert.deepEqual(sanitizedCsv, ['https://marcocerux.github.io', 'https://pilot.example.com']);

const allowedCors = buildCorsHeaders('https://marcocerux.github.io', defaultOrigins);
assert.equal(allowedCors['Access-Control-Allow-Origin'], 'https://marcocerux.github.io');
assert.equal(allowedCors['Vary'], 'Origin');
assert.ok(allowedCors['Access-Control-Allow-Methods'].includes('OPTIONS'));
assert.ok(allowedCors['Access-Control-Allow-Headers'].includes('X-Magma-Free-Ref'));
assert.ok(allowedCors['Access-Control-Expose-Headers'].includes('X-Magma-Worker-Gpu'));
assert.ok(allowedCors['Access-Control-Expose-Headers'].includes('X-Magma-Worker-Temp'));

const evilCors = buildCorsHeaders('https://evil.example', defaultOrigins);
assert.equal(evilCors['Access-Control-Allow-Origin'], undefined, 'Evil origin must NOT be reflected');
assert.equal(evilCors['Vary'], 'Origin');

const wildcardOriginCors = buildCorsHeaders('*', defaultOrigins);
assert.equal(wildcardOriginCors['Access-Control-Allow-Origin'], undefined, 'Wildcard origin must NEVER be emitted');

// ---------------------------------------------------------------------------
// 2. Timing-Safe Token Comparison & Public Demo Mode Guard (Fail-Closed)
// ---------------------------------------------------------------------------
assert.equal(timingSafeTokenEqual('', ''), false);
assert.equal(timingSafeTokenEqual('abc', ''), false);
assert.equal(timingSafeTokenEqual('', 'abc'), false);
assert.equal(timingSafeTokenEqual('secret-token-123', 'secret-token-123'), true);
assert.equal(timingSafeTokenEqual('secret-token-123', 'secret-token-124'), false);
assert.equal(timingSafeTokenEqual('short', 'much-longer-secret-token'), false);

// Mode OFF -> everything allowed (100% local retrocompat)
assert.equal(
  checkPublicDemoAccess({ method: 'POST', pathname: '/operator/plans/create', publicDemoMode: false }).allowed,
  true
);

// Mode ON -> public allowlisted routes pass without auth
const publicRoutes = [
  ['GET', '/'],
  ['GET', '/app'],
  ['GET', '/health'],
  ['GET', '/public/info'],
  ['GET', '/free/status'],
  ['POST', '/free/chat/stream'],
  ['GET', '/v1/models'],
  ['POST', '/v1/chat/completions'],
  ['POST', '/mcp'],
  ['GET', '/p2p/workers'],
  ['POST', '/p2p/heartbeat'],
  ['GET', '/locales/en.json'],
  ['GET', '/locales/it.json'],
];
for (const [method, pathname] of publicRoutes) {
  const res = checkPublicDemoAccess({ method, pathname, publicDemoMode: true, adminToken: '' });
  assert.equal(res.allowed, true, `Public demo route ${method} ${pathname} must be allowed`);
}

// Mode ON -> mutating/wallet/operator/worker/staker routes BLOCKED (403)
const blockedRoutes = [
  ['POST', '/operator/plans/create'],
  ['POST', '/operator/plans/toggle'],
  ['GET', '/operator/free-tier/status'],
  ['POST', '/operator/free-tier/config'],
  ['POST', '/operator/free-tier/settle'],
  ['POST', '/subscribe'],
  ['POST', '/session/open'],
  ['POST', '/session/close'],
  ['POST', '/worker/redeem'],
  ['POST', '/worker/restake'],
  ['POST', '/stake/delegate'],
  ['POST', '/epoch/breakage'],
  ['POST', '/p2p/spot-check'],
  ['POST', '/bounty/dispatch'],
  ['GET', '/balances'],
  ['GET', '/wallet/wdk'],
];
const TEST_ADMIN_TOKEN = 'test-pilot-admin-token-9f8e7d6c';
for (const [method, pathname] of blockedRoutes) {
  // Fail-closed when adminToken is empty
  const failClosed = checkPublicDemoAccess({
    method,
    pathname,
    authHeader: 'Bearer anything',
    publicDemoMode: true,
    adminToken: '',
  });
  assert.equal(failClosed.allowed, false, `${method} ${pathname} must be fail-closed when adminToken is empty`);
  assert.equal(failClosed.status, 403);

  // Blocked without auth
  const noAuth = checkPublicDemoAccess({
    method,
    pathname,
    authHeader: '',
    publicDemoMode: true,
    adminToken: TEST_ADMIN_TOKEN,
  });
  assert.equal(noAuth.allowed, false, `${method} ${pathname} must be blocked without Bearer token`);
  assert.equal(noAuth.status, 403);

  // Blocked with wrong Bearer token
  const wrongAuth = checkPublicDemoAccess({
    method,
    pathname,
    authHeader: 'Bearer wrong-token',
    publicDemoMode: true,
    adminToken: TEST_ADMIN_TOKEN,
  });
  assert.equal(wrongAuth.allowed, false, `${method} ${pathname} must reject wrong Bearer token`);
  assert.equal(wrongAuth.status, 403);

  // Allowed with valid Bearer token
  const okAuth = checkPublicDemoAccess({
    method,
    pathname,
    authHeader: `Bearer ${TEST_ADMIN_TOKEN}`,
    publicDemoMode: true,
    adminToken: TEST_ADMIN_TOKEN,
  });
  assert.equal(okAuth.allowed, true, `${method} ${pathname} must pass with valid Bearer token`);
}

// ---------------------------------------------------------------------------
// 3. Live Ephemeral HTTP Server Test (OPTIONS 204, CORS, 403/200, Worker Token)
// ---------------------------------------------------------------------------
const TEST_WORKER_TOKEN = 'test-worker-join-token-1a2b3c';
const testServer = http.createServer((req, res) => {
  const cors = buildCorsHeaders(req.headers.origin, DEFAULT_CORS_ORIGINS);
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  const guard = checkPublicDemoAccess({
    method: req.method,
    pathname: url.pathname,
    authHeader: req.headers.authorization,
    publicDemoMode: true,
    adminToken: TEST_ADMIN_TOKEN,
  });
  if (!guard.allowed) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: guard.error }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/p2p/heartbeat') {
    if (!timingSafeTokenEqual(req.headers['x-magma-worker-token'], TEST_WORKER_TOKEN)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Invalid worker token' }));
      return;
    }
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, pathname: url.pathname }));
});

await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
const { port } = testServer.address();
const base = `http://127.0.0.1:${port}`;

try {
  // OPTIONS preflight with allowed origin -> 204 + ACAO
  const preOk = await fetch(`${base}/free/chat/stream`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://marcocerux.github.io' },
  });
  assert.equal(preOk.status, 204);
  assert.equal(preOk.headers.get('access-control-allow-origin'), 'https://marcocerux.github.io');
  assert.equal(preOk.headers.get('vary'), 'Origin');

  // OPTIONS preflight with evil origin -> 204 WITHOUT ACAO
  const preEvil = await fetch(`${base}/free/chat/stream`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(preEvil.status, 204);
  assert.equal(preEvil.headers.get('access-control-allow-origin'), null);

  // GET /public/info & GET /free/status -> 200
  const pubInfo = await fetch(`${base}/public/info`, { headers: { Origin: 'https://marcocerux.github.io' } });
  assert.equal(pubInfo.status, 200);
  assert.equal(pubInfo.headers.get('access-control-allow-origin'), 'https://marcocerux.github.io');

  const freeStat = await fetch(`${base}/free/status`);
  assert.equal(freeStat.status, 200);

  // POST /operator/plans/create & POST /subscribe -> 403 without auth, 403 wrong token, 200 valid token
  assert.equal((await fetch(`${base}/operator/plans/create`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${base}/subscribe`, { method: 'POST' })).status, 403);
  assert.equal(
    (await fetch(`${base}/subscribe`, { method: 'POST', headers: { Authorization: 'Bearer nope' } })).status,
    403
  );
  assert.equal(
    (await fetch(`${base}/operator/plans/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` },
    })).status,
    200
  );

  // POST /p2p/heartbeat -> 401 without worker token, 200 with valid worker token
  assert.equal((await fetch(`${base}/p2p/heartbeat`, { method: 'POST' })).status, 401);
  assert.equal(
    (await fetch(`${base}/p2p/heartbeat`, {
      method: 'POST',
      headers: { 'X-Magma-Worker-Token': TEST_WORKER_TOKEN },
    })).status,
    200
  );
} finally {
  await new Promise((resolve) => testServer.close(resolve));
}

// ---------------------------------------------------------------------------
// 4. Standalone Worker VRAM Headroom (+15%) & Thermal Guard Helpers
// ---------------------------------------------------------------------------
const gpu12g = computeEligibleModelsForVram(12288, 11000, 62, 78);
assert.ok(gpu12g.eligible.includes('GEMMA4_4B_MULTIMODAL_Q4_K_M'));
assert.ok(gpu12g.eligible.includes('QWEN3_5_9B_MULTIMODAL_Q4_K_M'));
assert.equal(gpu12g.maxClass, 'LaptopGpu');

const gpuHot = computeEligibleModelsForVram(16384, 15000, 82, 78);
assert.deepEqual(gpuHot.eligible, [], 'Overheated GPU (>78C) must expose 0 eligible models');
assert.equal(gpuHot.maxClass, 'None');

// ---------------------------------------------------------------------------
// 5. Node --check Syntax Verification on Server & Worker
// ---------------------------------------------------------------------------
for (const file of ['magma-console-server.mjs', 'magma-qvac-worker.mjs', 'config-loader.mjs']) {
  execFileSync(process.execPath, ['--check', path.join(__dirname, file)], { stdio: 'pipe' });
}

console.log(
  JSON.stringify(
    {
      ok: true,
      corsAllowlist: 'PASS',
      optionsPreflight204: 'PASS',
      publicDemoGuardFailClosed: 'PASS',
      workerJoinTokenTimingSafe: 'PASS',
      workerVramAndThermalGuard: 'PASS',
      syntaxCheckServerAndWorker: 'PASS',
    },
    null,
    2
  )
);
