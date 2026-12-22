/**
 * E2E Regression & Security Tests for KZ-028 Verified Uptime & Founding Worker Stipend Ledger
 * Zero GPU / Zero network required.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { UptimeStipendLedger } from './uptime-stipend-ledger.mjs';
import { checkPublicDemoAccess, checkSurfaceAccess } from './config-loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}:`, err?.message || err);
    process.exitCode = 1;
  }
}

console.log('=== Magma Verified Uptime & Founding Worker Stipend E2E Tests (KZ-028) ===');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'magma-stipend-test-'));
const ledgerPath = path.join(tmpDir, 'uptime-ledger.json');
const workerA = '0x17E8763a3696DA9740dc4e7447C493810ce17cFC';
const workerFake = '0x000000000000000000000000000000000000dEaD';

test('1. Passing live GPU spot-check credits +0.25h and $0.01 at $0.04/h', () => {
  const ledger = new UptimeStipendLedger({
    persistPath: ledgerPath,
    rateUsdPerHour: 0.04,
    monthlyCapUsd: 25,
    intervalSecs: 900,
    minTokPerSec: 25,
    maxLatencyMs: 15000,
  });
  const res = ledger.recordCheckResult({
    worker: workerA,
    gpu: 'NVIDIA GeForce RTX 3060 Ti',
    passed: true,
    tokPerSec: 91.2,
    elapsedMs: 420,
  });
  assert.equal(res.ok, true);
  assert.equal(res.verified, true);
  assert.equal(res.credited_usd, 0.01);
  assert.equal(res.summary.verified_hours, 0.25);
  assert.equal(res.summary.accrued_usd, 0.01);
  assert.equal(res.summary.unpaid_usd, 0.01);
  assert.equal(res.summary.passed_checks, 1);
  assert.equal(res.summary.failed_checks, 0);
  assert.equal(res.summary.last_status, 'verified');
});

test('2. Anti-Sybil: slow/CPU-faked or high-latency worker earns $0 and logs failed check', () => {
  const ledger = new UptimeStipendLedger({ persistPath: ledgerPath });
  const slowRes = ledger.recordCheckResult({
    worker: workerFake,
    gpu: 'Fake CPU Spoof',
    passed: true,
    tokPerSec: 6.4, // below 25 tok/s threshold
    elapsedMs: 2800,
  });
  assert.equal(slowRes.verified, false);
  assert.equal(slowRes.credited_usd, 0);
  assert.equal(slowRes.summary.verified_hours, 0);
  assert.equal(slowRes.summary.failed_checks, 1);
  assert.match(slowRes.summary.last_reason, /below min 25/);

  const timeoutRes = ledger.recordCheckResult({
    worker: workerFake,
    gpu: 'Fake CPU Spoof',
    passed: true,
    tokPerSec: 50,
    elapsedMs: 19500, // exceeds 15000ms
  });
  assert.equal(timeoutRes.verified, false);
  assert.equal(timeoutRes.credited_usd, 0);
  assert.equal(timeoutRes.summary.failed_checks, 2);
  assert.match(timeoutRes.summary.last_reason, /exceeded max 15000ms/);
});

test('3. Monthly budget cap hard-clamps accrual (zero budget runaway)', () => {
  const capLedger = new UptimeStipendLedger({
    rateUsdPerHour: 1.0,
    monthlyCapUsd: 0.5,
    intervalSecs: 900,
  });
  const r1 = capLedger.recordCheckResult({ worker: workerA, passed: true, tokPerSec: 88, elapsedMs: 300 });
  const r2 = capLedger.recordCheckResult({ worker: workerA, passed: true, tokPerSec: 88, elapsedMs: 300 });
  const r3 = capLedger.recordCheckResult({ worker: workerA, passed: true, tokPerSec: 88, elapsedMs: 300 });
  assert.equal(r1.credited_usd, 0.25);
  assert.equal(r2.credited_usd, 0.25);
  assert.equal(r3.credited_usd, 0);
  assert.equal(r3.summary.accrued_usd, 0.5);
  assert.equal(r3.summary.last_status, 'capped');
});

test('4. markPaid settles unpaid balance and records payout audit reference', () => {
  const ledger = new UptimeStipendLedger({ persistPath: ledgerPath });
  const settled = ledger.markPaid({ worker: workerA, txRef: 'arb-tx-0xabc123' });
  assert.equal(settled.ok, true);
  assert.equal(settled.payout.amount_usd, 0.01);
  assert.equal(settled.payout.tx_ref, 'arb-tx-0xabc123');
  assert.equal(settled.summary.paid_usd, 0.01);
  assert.equal(settled.summary.unpaid_usd, 0);

  const dup = ledger.markPaid({ worker: workerA });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 400);
});

test('5. Persistence across reload + updateConfig preserves state', () => {
  const ledger1 = new UptimeStipendLedger({ persistPath: ledgerPath });
  const cfg = ledger1.updateConfig({ rateUsdPerHour: 0.05, monthlyCapUsd: 30 });
  assert.equal(cfg.rate_usd_hr, 0.05);
  assert.equal(cfg.monthly_cap_usd, 30);

  const ledger2 = new UptimeStipendLedger({ persistPath: ledgerPath });
  const fleet = ledger2.getFleetSummary();
  assert.equal(fleet.rate_usd_hr, 0.05);
  assert.equal(fleet.monthly_cap_usd, 30);
  assert.equal(fleet.workers.length, 2);
  assert.equal(fleet.recent_payouts.length, 1);
  assert.equal(fleet.recent_payouts[0].tx_ref, 'arb-tx-0xabc123');
});

test('6. Public Demo fail-closed 403 & Operator surface isolation on /operator/stipend*', () => {
  const routes = [
    ['GET', '/operator/stipend'],
    ['POST', '/operator/stipend/check-now'],
    ['POST', '/operator/stipend/mark-paid'],
  ];
  for (const [method, pathname] of routes) {
    const blocked = checkPublicDemoAccess({
      method,
      pathname,
      authHeader: '',
      publicDemoMode: true,
      adminToken: 'secret-admin-tok',
    });
    assert.equal(blocked.allowed, false, `${method} ${pathname} must be blocked without admin token`);
    assert.equal(blocked.status, 403);

    const allowed = checkPublicDemoAccess({
      method,
      pathname,
      authHeader: 'Bearer secret-admin-tok',
      publicDemoMode: true,
      adminToken: 'secret-admin-tok',
    });
    assert.equal(allowed.allowed, true, `${method} ${pathname} must allow valid admin Bearer`);

    assert.equal(checkSurfaceAccess('app', pathname).allowed, false);
    assert.equal(checkSurfaceAccess('worker', pathname).allowed, false);
    assert.equal(checkSurfaceAccess('operator', pathname).allowed, true);
  }
});

test('7. Static UI security audit: zero innerHTML / eval / external CDN in gamer & operator dashboards', () => {
  for (const rel of ['qvac-runtime/worker-dashboard.html', 'site/operator/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/innerHTML\s*=/.test(html), false, `${rel} must not use innerHTML`);
    assert.equal(/\beval\s*\(/.test(html), false, `${rel} must not use eval()`);
    assert.equal(/https?:\/\/(cdn\.|unpkg\.|cdnjs\.|fonts\.googleapis)/i.test(html), false, `${rel} must have zero external CDN`);
  }
});

try {
  fs.rmSync(tmpDir, { recursive: true, force: true });
} catch {}

if (process.exitCode) {
  console.error(`=== FAILED (${passed}/7 passed) ===`);
} else {
  console.log(`=== ALL ${passed}/7 VERIFIED UPTIME STIPEND TESTS PASSED ===`);
}
