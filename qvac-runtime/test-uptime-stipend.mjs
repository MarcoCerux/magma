/**
 * E2E Regression & Security Tests for KZ-028 Verified Uptime & Founding Worker Stipend Ledger
 * Covers:
 *  - Auto GPU Tier Pricing (-20% vs Vast.ai marketplace median)
 *  - Hybrid Whitelist (Vast.ai H24 excluded at €0; enrolled community workers draw budget)
 *  - Double Cap enforcement (Per-Worker Monthly Cap + Host Fleet Monthly Budget)
 *  - Anti-Sybil spot-check thresholds (>= 25 tok/s, <= 15s latency)
 *  - Payout audit trail & disk persistence (0600)
 *  - Public Demo fail-closed 403 & Operator surface isolation on all /operator/stipend* routes
 *  - Zero innerHTML / eval / external CDN audit on Gamer & Operator dashboards
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { UptimeStipendLedger, evaluateGpuStipendTier } from './uptime-stipend-ledger.mjs';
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

console.log('=== Magma Verified Uptime, GPU Auto-Tier & Hybrid Stipend E2E Tests (KZ-028) ===');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'magma-stipend-test-'));
const ledgerPath = path.join(tmpDir, 'uptime-ledger.json');
const workerVast = '0x17E8763a3696DA9740dc4e7447C493810ce17cFC';
const workerGamerA = '0x1111111111111111111111111111111111111111';
const workerGamerB = '0x2222222222222222222222222222222222222222';
const workerFake = '0x000000000000000000000000000000000000dEaD';

test('1. Auto GPU Tier Pricing evaluates -20% vs Vast.ai across consumer & enterprise GPUs', () => {
  const m8 = evaluateGpuStipendTier({ gpu: 'NVIDIA GeForce RTX 3060 Ti', vramTotalMib: 8192, currency: 'EUR', discountPct: 20 });
  const m16 = evaluateGpuStipendTier({ gpu: 'NVIDIA GeForce RTX 4080', vramTotalMib: 16384, currency: 'EUR', discountPct: 20 });
  const l24_3090 = evaluateGpuStipendTier({ gpu: 'NVIDIA GeForce RTX 3090', vramTotalMib: 24576, currency: 'EUR', discountPct: 20 });
  const l24_4090 = evaluateGpuStipendTier({ gpu: 'NVIDIA GeForce RTX 4090', vramTotalMib: 24576, currency: 'EUR', discountPct: 20 });
  const l32_5090 = evaluateGpuStipendTier({ gpu: 'NVIDIA GeForce RTX 5090', vramTotalMib: 32768, currency: 'EUR', discountPct: 20 });
  const xl_h100 = evaluateGpuStipendTier({ gpu: 'NVIDIA H100 80GB HBM3', vramTotalMib: 81920, currency: 'EUR', discountPct: 20 });

  assert.equal(m8.tier, 'M8');
  assert.equal(m16.tier, 'M16');
  assert.equal(l24_3090.tier, 'L24');
  assert.equal(l24_4090.tier, 'L24-4090');
  assert.equal(l32_5090.tier, 'L32');
  assert.equal(xl_h100.tier, 'XL');
  assert.ok(m8.magma_rate_hr < m8.vast_ref_hr, 'M8 must be strictly below Vast.ai ref');
  assert.ok(m8.magma_rate_hr < m16.magma_rate_hr && m16.magma_rate_hr < l24_4090.magma_rate_hr && l24_4090.magma_rate_hr < xl_h100.magma_rate_hr);
});

test('2. Hybrid Whitelist keeps Self-Hosted Vast.ai H24 excluded (€0 budget spent)', () => {
  const ledger = new UptimeStipendLedger({
    persistPath: ledgerPath,
    currency: 'EUR',
    fleetMonthlyBudget: 60,
    perWorkerMonthlyCap: 20,
    enrollMode: 'whitelist',
  });
  const vastRes = ledger.recordCheckResult({
    worker: workerVast,
    gpu: 'NVIDIA GeForce RTX 3060 Ti',
    vramTotalMib: 8192,
    transportMode: 'direct-http',
    passed: true,
    tokPerSec: 94.5,
    elapsedMs: 380,
  });
  assert.equal(vastRes.ok, true);
  assert.equal(vastRes.enrolled, false);
  assert.equal(vastRes.credited_usd, 0);
  assert.equal(vastRes.summary.last_status, 'excluded');
  assert.equal(ledger.getTotalFleetAccrued(), 0);
});

test('3. Enrolling a community worker activates GPU-tier auto-pricing (-20% vs Vast.ai)', () => {
  const ledger = new UptimeStipendLedger({ persistPath: ledgerPath });
  const enr = ledger.setWorkerEnrollment({
    worker: workerGamerA,
    enrolled: true,
    gpu: 'NVIDIA GeForce RTX 3060 Ti',
    vramTotalMib: 8192,
    transportMode: 'reverse-ws',
    tag: 'Founding Gamer',
  });
  assert.equal(enr.ok, true);
  assert.equal(enr.summary.enrolled, true);
  assert.equal(enr.summary.tier, 'M8');

  const res = ledger.recordCheckResult({
    worker: workerGamerA,
    gpu: 'NVIDIA GeForce RTX 3060 Ti',
    vramTotalMib: 8192,
    transportMode: 'reverse-ws',
    passed: true,
    tokPerSec: 91.2,
    elapsedMs: 420,
    creditMinutes: 60, // 1 full verified hour
  });
  assert.equal(res.verified, true);
  assert.equal(res.enrolled, true);
  assert.equal(res.credited_usd, 0.055); // €0.055/hr (-20% vs Vast €0.069/hr)
  assert.equal(res.summary.verified_hours, 1);
  assert.equal(res.summary.accrued_usd, 0.055);
  assert.equal(res.summary.last_status, 'verified');
});

test('4. Anti-Sybil: slow/CPU-faked or high-latency enrolled worker earns €0 and logs failed check', () => {
  const ledger = new UptimeStipendLedger({ persistPath: ledgerPath });
  ledger.setWorkerEnrollment({ worker: workerFake, enrolled: true, gpu: 'Fake CPU Spoof', vramTotalMib: 8192 });

  const slowRes = ledger.recordCheckResult({
    worker: workerFake,
    gpu: 'Fake CPU Spoof',
    passed: true,
    tokPerSec: 6.4,
    elapsedMs: 2800,
  });
  assert.equal(slowRes.verified, false);
  assert.equal(slowRes.credited_usd, 0);
  assert.equal(slowRes.summary.failed_checks, 1);
  assert.match(slowRes.summary.last_reason, /below min 15/);

  const timeoutRes = ledger.recordCheckResult({
    worker: workerFake,
    gpu: 'Fake CPU Spoof',
    passed: true,
    tokPerSec: 50,
    elapsedMs: 19500,
  });
  assert.equal(timeoutRes.verified, false);
  assert.equal(timeoutRes.credited_usd, 0);
  assert.equal(timeoutRes.summary.failed_checks, 2);
  assert.match(timeoutRes.summary.last_reason, /exceeded max 15000ms/);
});

test('5. Double Cap hard-clamps BOTH per-worker cap (€20) AND Host Fleet Budget (€25)', () => {
  const capLedger = new UptimeStipendLedger({
    currency: 'EUR',
    fleetMonthlyBudget: 25,
    perWorkerMonthlyCap: 20,
    useAutoGpuPricing: false,
    rateUsdPerHour: 5.0,
    enrollMode: 'whitelist',
  });
  capLedger.setWorkerEnrollment({ worker: workerGamerA, enrolled: true, gpu: 'RTX 4090', vramTotalMib: 24576 });
  capLedger.setWorkerEnrollment({ worker: workerGamerB, enrolled: true, gpu: 'RTX 4090', vramTotalMib: 24576 });

  // Gamer A runs 4 hours @ €5/h -> hits per-worker cap €20; next hour credits €0!
  capLedger.recordCheckResult({ worker: workerGamerA, passed: true, tokPerSec: 120, elapsedMs: 200, creditMinutes: 240 });
  const a2 = capLedger.recordCheckResult({ worker: workerGamerA, passed: true, tokPerSec: 120, elapsedMs: 200, creditMinutes: 60 });
  assert.equal(a2.credited_usd, 0);
  assert.equal(a2.summary.accrued_usd, 20);
  assert.equal(a2.summary.last_status, 'capped');

  // Gamer B runs 2 hours @ €5/h (€10 raw) -> clamped by Host Fleet Budget remaining (€5 left of €25)!
  const b1 = capLedger.recordCheckResult({ worker: workerGamerB, passed: true, tokPerSec: 120, elapsedMs: 200, creditMinutes: 120 });
  assert.equal(b1.credited_usd, 5);
  assert.equal(capLedger.getTotalFleetAccrued(), 25);

  const b2 = capLedger.recordCheckResult({ worker: workerGamerB, passed: true, tokPerSec: 120, elapsedMs: 200, creditMinutes: 60 });
  assert.equal(b2.credited_usd, 0);
  assert.equal(b2.summary.last_status, 'fleet_budget_reached');
});

test('6. auto_community mode enrolls outbound reverse-ws gamers while still excluding direct-http Vast.ai', () => {
  const autoLedger = new UptimeStipendLedger({
    currency: 'EUR',
    fleetMonthlyBudget: 100,
    perWorkerMonthlyCap: 20,
    enrollMode: 'auto_community',
  });
  assert.equal(autoLedger.isWorkerEnrolled(workerVast, { transportMode: 'direct-http' }), false);
  assert.equal(autoLedger.isWorkerEnrolled(workerGamerB, { transportMode: 'reverse-ws' }), true);
});

test('7. markPaid settles unpaid balance and records currency + TX reference', () => {
  const ledger = new UptimeStipendLedger({ persistPath: ledgerPath });
  const settled = ledger.markPaid({ worker: workerGamerA, txRef: 'arb-tx-0xabc123' });
  assert.equal(settled.ok, true);
  assert.equal(settled.payout.amount_usd, 0.055);
  assert.equal(settled.payout.currency, 'EUR');
  assert.equal(settled.payout.tx_ref, 'arb-tx-0xabc123');
  assert.equal(settled.summary.unpaid_usd, 0);
  assert.equal(settled.summary.payouts.length, 1);
  assert.equal(settled.summary.payouts[0].tx_ref, 'arb-tx-0xabc123');

  const dup = ledger.markPaid({ worker: workerGamerA });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 400);
});

test('8. Persistence across reload preserves Host Budget, currency, whitelist enrollments & payouts', () => {
  const ledger1 = new UptimeStipendLedger({ persistPath: ledgerPath });
  ledger1.updateConfig({ currency: 'EUR', fleetMonthlyBudget: 100, perWorkerMonthlyCap: 20, discountVsVastPct: 20 });

  const ledger2 = new UptimeStipendLedger({ persistPath: ledgerPath });
  const fleet = ledger2.getFleetSummary();
  assert.equal(fleet.currency, 'EUR');
  assert.equal(fleet.fleet_monthly_budget, 100);
  assert.equal(fleet.per_worker_monthly_cap, 20);
  assert.equal(fleet.founding_slots, 5);
  assert.equal(fleet.enrolled_count, 2); // workerGamerA + workerFake
  assert.equal(ledger2.isWorkerEnrolled(workerVast), false);
  assert.equal(ledger2.isWorkerEnrolled(workerGamerA), true);
  assert.equal(fleet.recent_payouts[0].tx_ref, 'arb-tx-0xabc123');
});

test('9. Public Demo fail-closed 403 & Operator surface isolation on ALL /operator/stipend* routes', () => {
  const routes = [
    ['GET', '/operator/stipend'],
    ['POST', '/operator/stipend/check-now'],
    ['POST', '/operator/stipend/mark-paid'],
    ['POST', '/operator/stipend/enroll'],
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

test('10. Static UI security audit: zero innerHTML / eval / external CDN in gamer & operator dashboards', () => {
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
  console.error(`=== FAILED (${passed}/10 passed) ===`);
} else {
  console.log(`=== ALL ${passed}/10 VERIFIED UPTIME STIPEND TESTS PASSED ===`);
}
