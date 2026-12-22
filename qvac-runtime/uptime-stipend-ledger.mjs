/**
 * Magma Founding GPU Worker Verified Uptime & Stipend Ledger (KZ-028 / v0.9.6-verified-stipend)
 *
 * Prevents idle-farming / Sybil abuse when offering guaranteed hourly stipends
 * (e.g., $0.04/verified hr, capped at $25/month per Founding GPU Worker).
 *
 * A worker only earns verified uptime credit when it passes a live inference
 * spot-check proving real GPU compute speed (`>= minTokPerSec`) and bounded latency.
 * Zero external dependencies; persisted locally with chmod 0600.
 */
import fs from 'node:fs';
import path from 'node:path';

export class UptimeStipendLedger {
  constructor({
    persistPath = '',
    rateUsdPerHour = 0.04,
    monthlyCapUsd = 25.0,
    intervalSecs = 900,
    minTokPerSec = 25,
    maxLatencyMs = 15000,
  } = {}) {
    this.persistPath = persistPath ? path.resolve(persistPath) : '';
    this.rateUsdPerHour = Math.max(0, Math.min(2.0, Number(rateUsdPerHour ?? 0.04)));
    this.monthlyCapUsd = Math.max(0, Math.min(500, Number(monthlyCapUsd ?? 25.0)));
    this.intervalSecs = Math.max(60, Math.min(3600, Math.floor(Number(intervalSecs ?? 900))));
    this.minTokPerSec = Math.max(1, Number(minTokPerSec ?? 25));
    this.maxLatencyMs = Math.max(1000, Number(maxLatencyMs ?? 15000));
    this.workers = new Map(); // addrLower -> record
    this.payouts = []; // audit log of settled USDt / Steam Gift Card payouts
    this._load();
  }

  _load() {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (Number.isFinite(Number(raw.rateUsdPerHour))) this.rateUsdPerHour = Number(raw.rateUsdPerHour);
      if (Number.isFinite(Number(raw.monthlyCapUsd))) this.monthlyCapUsd = Number(raw.monthlyCapUsd);
      if (Array.isArray(raw.workers)) {
        for (const w of raw.workers) {
          if (w && w.worker) this.workers.set(String(w.worker).toLowerCase(), w);
        }
      }
      if (Array.isArray(raw.payouts)) {
        this.payouts = raw.payouts.slice(-200);
      }
    } catch {}
  }

  _save() {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const data = {
        schema: 'magma-uptime-stipend/v1',
        updatedAtSecs: Math.floor(Date.now() / 1000),
        rateUsdPerHour: this.rateUsdPerHour,
        monthlyCapUsd: this.monthlyCapUsd,
        intervalSecs: this.intervalSecs,
        workers: [...this.workers.values()],
        payouts: this.payouts.slice(-200),
      };
      fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    } catch {}
  }

  updateConfig({ rateUsdPerHour, monthlyCapUsd } = {}) {
    if (Number.isFinite(Number(rateUsdPerHour))) {
      this.rateUsdPerHour = Math.max(0, Math.min(2.0, Number(rateUsdPerHour)));
    }
    if (Number.isFinite(Number(monthlyCapUsd))) {
      this.monthlyCapUsd = Math.max(0, Math.min(500, Number(monthlyCapUsd)));
    }
    this._save();
    return {
      rate_usd_hr: this.rateUsdPerHour,
      monthly_cap_usd: this.monthlyCapUsd,
      interval_secs: this.intervalSecs,
    };
  }

  _getOrCreate(workerAddr, gpu = 'NVIDIA GPU') {
    const worker = String(workerAddr || '').trim();
    const key = worker.toLowerCase();
    let rec = this.workers.get(key);
    if (!rec) {
      rec = {
        worker,
        gpu: String(gpu || 'NVIDIA GPU').slice(0, 80),
        passedChecks: 0,
        failedChecks: 0,
        verifiedMinutes: 0,
        accruedUsd: 0,
        paidUsd: 0,
        lastCheckSecs: 0,
        lastTokPerSec: 0,
        lastElapsedMs: 0,
        lastStatus: 'pending',
        lastReason: '',
      };
      this.workers.set(key, rec);
    } else if (gpu) {
      rec.gpu = String(gpu).slice(0, 80);
    }
    return rec;
  }

  /**
   * Evaluates and records a live spot-check result.
   * Only credits verified uptime minutes if `passed === true`, `tokPerSec >= minTokPerSec`,
   * and `elapsedMs <= maxLatencyMs`, respecting the per-worker `monthlyCapUsd`.
   */
  recordCheckResult({
    worker,
    gpu = 'NVIDIA GPU',
    passed = false,
    tokPerSec = 0,
    elapsedMs = 0,
    reason = '',
    creditMinutes = this.intervalSecs / 60,
    nowSecs = Math.floor(Date.now() / 1000),
  }) {
    const addr = String(worker || '').trim();
    if (!addr) return { ok: false, error: 'Missing worker address' };
    const rec = this._getOrCreate(addr, gpu);
    const speedOk = Number(tokPerSec || 0) >= this.minTokPerSec;
    const latencyOk = Number(elapsedMs || 0) > 0 && Number(elapsedMs || 0) <= this.maxLatencyMs;
    const verified = Boolean(passed && speedOk && latencyOk);

    rec.lastCheckSecs = nowSecs;
    rec.lastTokPerSec = Number(Number(tokPerSec || 0).toFixed(1));
    rec.lastElapsedMs = Math.max(0, Math.round(Number(elapsedMs || 0)));

    let creditedUsd = 0;
    if (verified) {
      rec.passedChecks += 1;
      const mins = Math.max(1, Number(creditMinutes || 15));
      rec.verifiedMinutes = Number((rec.verifiedMinutes + mins).toFixed(2));
      const rawDeltaUsd = (mins / 60) * this.rateUsdPerHour;
      const remainingCap = Math.max(0, this.monthlyCapUsd - rec.accruedUsd);
      creditedUsd = Number(Math.min(rawDeltaUsd, remainingCap).toFixed(4));
      rec.accruedUsd = Number((rec.accruedUsd + creditedUsd).toFixed(4));
      rec.lastStatus = remainingCap > 0 ? 'verified' : 'capped';
      rec.lastReason = remainingCap > 0 ? 'spot-check passed' : 'monthly cap reached';
    } else {
      rec.failedChecks += 1;
      rec.lastStatus = 'failed';
      rec.lastReason =
        reason ||
        (!passed
          ? 'spot-check execution failed'
          : !speedOk
            ? `tok/s ${rec.lastTokPerSec} below min ${this.minTokPerSec}`
            : `latency ${rec.lastElapsedMs}ms exceeded max ${this.maxLatencyMs}ms`);
    }

    this._save();
    return {
      ok: true,
      verified,
      credited_usd: creditedUsd,
      summary: this.getWorkerSummary(addr),
    };
  }

  markPaid({ worker, amountUsd, txRef = 'manual-payout' } = {}) {
    const addr = String(worker || '').trim();
    const key = addr.toLowerCase();
    const rec = this.workers.get(key);
    if (!rec) {
      return { ok: false, status: 404, error: 'Worker not found in uptime stipend ledger.' };
    }
    const unpaid = Math.max(0, Number((rec.accruedUsd - rec.paidUsd).toFixed(4)));
    const amt = amountUsd !== undefined && Number.isFinite(Number(amountUsd)) && Number(amountUsd) > 0
      ? Math.min(unpaid, Number(amountUsd))
      : unpaid;
    if (amt <= 0) {
      return { ok: false, status: 400, error: 'No unpaid stipend balance for this worker.' };
    }
    rec.paidUsd = Number((rec.paidUsd + amt).toFixed(4));
    const payout = {
      worker: rec.worker,
      amount_usd: Number(amt.toFixed(4)),
      tx_ref: String(txRef || 'manual-payout').slice(0, 120),
      paid_at_secs: Math.floor(Date.now() / 1000),
    };
    this.payouts.push(payout);
    this._save();
    return { ok: true, payout, summary: this.getWorkerSummary(rec.worker) };
  }

  getWorkerSummary(workerAddr) {
    const key = String(workerAddr || '').trim().toLowerCase();
    const rec = this.workers.get(key);
    if (!rec) {
      return {
        worker: String(workerAddr || ''),
        verified_hours: 0,
        passed_checks: 0,
        failed_checks: 0,
        accrued_usd: 0,
        paid_usd: 0,
        unpaid_usd: 0,
        rate_usd_hr: this.rateUsdPerHour,
        monthly_cap_usd: this.monthlyCapUsd,
        last_status: 'pending',
        last_check_secs: 0,
      };
    }
    const unpaid = Math.max(0, Number((rec.accruedUsd - rec.paidUsd).toFixed(4)));
    return {
      worker: rec.worker,
      gpu: rec.gpu,
      verified_hours: Number((rec.verifiedMinutes / 60).toFixed(2)),
      passed_checks: rec.passedChecks,
      failed_checks: rec.failedChecks,
      accrued_usd: Number(rec.accruedUsd.toFixed(4)),
      paid_usd: Number(rec.paidUsd.toFixed(4)),
      unpaid_usd: unpaid,
      rate_usd_hr: this.rateUsdPerHour,
      monthly_cap_usd: this.monthlyCapUsd,
      last_status: rec.lastStatus,
      last_reason: rec.lastReason,
      last_tok_per_sec: rec.lastTokPerSec,
      last_check_secs: rec.lastCheckSecs,
    };
  }

  getFleetSummary() {
    const list = [...this.workers.values()].map((r) => this.getWorkerSummary(r.worker));
    const totalVerifiedHours = Number(list.reduce((a, w) => a + w.verified_hours, 0).toFixed(2));
    const totalAccruedUsd = Number(list.reduce((a, w) => a + w.accrued_usd, 0).toFixed(4));
    const totalUnpaidUsd = Number(list.reduce((a, w) => a + w.unpaid_usd, 0).toFixed(4));
    return {
      rate_usd_hr: this.rateUsdPerHour,
      monthly_cap_usd: this.monthlyCapUsd,
      interval_secs: this.intervalSecs,
      min_tok_per_sec: this.minTokPerSec,
      total_verified_hours: totalVerifiedHours,
      total_accrued_usd: totalAccruedUsd,
      total_unpaid_usd: totalUnpaidUsd,
      workers: list,
      recent_payouts: this.payouts.slice(-20).reverse(),
    };
  }
}
