/**
 * Magma Founding GPU Worker Verified Uptime & Stipend Ledger (KZ-028 / v0.9.6-verified-stipend)
 *
 * Hybrid Anti-Sybil Stipend Engine:
 *  - Auto-evaluates GPU hourly rate at -20% below Vast.ai marketplace median
 *    using signed `nvidia-smi` telemetry (GPU model + VRAM).
 *  - Enforces a strict DOUBLE CAP:
 *      1. Host Fleet Monthly Budget (e.g., €60/mo or €100/mo — absolute ceiling).
 *      2. Per-Worker Monthly Cap (e.g., €20/mo — prevents single-GPU monopolization).
 *  - Supports Hybrid Fleet Whitelist (`enrollMode: 'whitelist'` default):
 *      - Self-hosted / Vast.ai H24 nodes stay `enrolled: false` (€0 stipend budget spent).
 *      - Only explicitly enrolled community workers draw from the Host Stipend Budget.
 *  - Anti-Sybil Spot-Checks: credit accrues ONLY on verified live inference (`>= minTokPerSec`, `<= maxLatencyMs`).
 *  - Zero external dependencies; persisted locally with chmod 0600.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Evaluates a GPU's hourly stipend tier at ~20% below Vast.ai gross marketplace median.
 * Supports EUR (default, ~0.92x USD) and USD.
 */
export function evaluateGpuStipendTier({
  gpu = '',
  vramTotalMib = 0,
  currency = 'EUR',
  discountPct = 20,
} = {}) {
  const name = String(gpu || '').toLowerCase();
  const vramGb = Math.round(Math.max(0, Number(vramTotalMib || 0)) / 1024);
  const discMult = Math.max(0.1, Math.min(1.0, (100 - Number(discountPct ?? 20)) / 100));
  const fx = String(currency || 'EUR').toUpperCase() === 'EUR' ? 0.92 : 1.0;

  let tier = 'M8';
  let label = 'Tier M8 (8–11 GB)';
  let vastUsdHr = 0.075;

  if (/(b300|b200|h200|h100|a100)/.test(name) || vramGb >= 70) {
    tier = 'XL';
    label = 'Tier XL (80 GB+ QVAC Grid)';
    vastUsdHr = /(b300|b200)/.test(name) ? 4.5 : /(h200)/.test(name) ? 3.2 : 2.0;
  } else if (/(5090|a6000|l40|rtx 6000)/.test(name) || vramGb >= 32) {
    tier = 'L32';
    label = 'Tier L32 (32–48 GB)';
    vastUsdHr = 0.65;
  } else if (/4090/.test(name)) {
    tier = 'L24-4090';
    label = 'Tier L24 (RTX 4090 24 GB)';
    vastUsdHr = 0.40;
  } else if (/(3090|a5000|5080)/.test(name) || vramGb >= 22) {
    tier = 'L24';
    label = 'Tier L24 (24 GB Workstation)';
    vastUsdHr = 0.20;
  } else if (/(4080|4070 ti|5070 ti|4060 ti.*16)/.test(name) || vramGb >= 15) {
    tier = 'M16';
    label = 'Tier M16 (16 GB Performance)';
    vastUsdHr = 0.18;
  } else if (/(4070|3080|5070|3060.*12)/.test(name) || vramGb >= 11) {
    tier = 'M12';
    label = 'Tier M12 (12 GB Mid-High)';
    vastUsdHr = 0.12;
  } else if (vramGb >= 7 || /(3060|3070|4060|2080)/.test(name)) {
    tier = 'M8';
    label = 'Tier M8 (8 GB Consumer)';
    vastUsdHr = 0.075;
  } else {
    tier = 'S';
    label = 'Tier S (<8 GB Edge)';
    vastUsdHr = 0.035;
  }

  const vastRefHr = Number((vastUsdHr * fx).toFixed(3));
  const magmaRateHr = Number((vastUsdHr * discMult * fx).toFixed(3));

  return {
    tier,
    label,
    vram_gb: vramGb,
    vast_ref_hr: vastRefHr,
    magma_rate_hr: magmaRateHr,
    discount_pct: Number(discountPct ?? 20),
    currency: String(currency || 'EUR').toUpperCase() === 'USD' ? 'USD' : 'EUR',
  };
}

export class UptimeStipendLedger {
  constructor({
    persistPath = '',
    currency = 'EUR',
    fleetMonthlyBudget = 60.0,
    perWorkerMonthlyCap = 20.0,
    // Backwards-compatible aliases
    monthlyCapUsd,
    rateUsdPerHour,
    discountVsVastPct = 20,
    useAutoGpuPricing = true,
    enrollMode = 'whitelist', // 'whitelist' (only explicitly enrolled workers) | 'auto_community'
    intervalSecs = 900,
    minTokPerSec = 15,
    maxLatencyMs = 15000,
  } = {}) {
    this.persistPath = persistPath ? path.resolve(persistPath) : '';
    this.currency = String(currency || 'EUR').toUpperCase() === 'USD' ? 'USD' : 'EUR';
    this.fleetMonthlyBudget = Math.max(0, Math.min(10000, Number(fleetMonthlyBudget ?? 60.0)));
    const resolvedWorkerCap = monthlyCapUsd !== undefined ? monthlyCapUsd : perWorkerMonthlyCap;
    this.perWorkerMonthlyCap = Math.max(0, Math.min(1000, Number(resolvedWorkerCap ?? 20.0)));
    this.fallbackFlatRateHr =
      rateUsdPerHour !== undefined && Number.isFinite(Number(rateUsdPerHour))
        ? Math.max(0, Math.min(5.0, Number(rateUsdPerHour)))
        : 0.055;
    this.discountVsVastPct = Math.max(0, Math.min(80, Number(discountVsVastPct ?? 20)));
    this.useAutoGpuPricing = rateUsdPerHour !== undefined ? false : Boolean(useAutoGpuPricing);
    this.enrollMode = enrollMode === 'auto_community' ? 'auto_community' : 'whitelist';
    this.intervalSecs = Math.max(60, Math.min(3600, Math.floor(Number(intervalSecs ?? 900))));
    this.minTokPerSec = Math.max(1, Number(minTokPerSec ?? 15));
    this.maxLatencyMs = Math.max(1000, Number(maxLatencyMs ?? 15000));
    this.workers = new Map(); // addrLower -> record
    this.payouts = []; // audit log of settled USDt / EUR / Steam Gift Card payouts
    this._load();
  }

  // Legacy getters for backwards compatibility
  get rateUsdPerHour() {
    return this.fallbackFlatRateHr;
  }
  get monthlyCapUsd() {
    return this.perWorkerMonthlyCap;
  }

  _currencySymbol() {
    return this.currency === 'USD' ? '$' : '€';
  }

  _load() {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (raw.currency === 'EUR' || raw.currency === 'USD') this.currency = raw.currency;
      if (Number.isFinite(Number(raw.fleetMonthlyBudget))) this.fleetMonthlyBudget = Number(raw.fleetMonthlyBudget);
      if (Number.isFinite(Number(raw.perWorkerMonthlyCap))) {
        this.perWorkerMonthlyCap = Number(raw.perWorkerMonthlyCap);
      } else if (Number.isFinite(Number(raw.monthlyCapUsd))) {
        this.perWorkerMonthlyCap = Number(raw.monthlyCapUsd);
      }
      if (Number.isFinite(Number(raw.fallbackFlatRateHr))) {
        this.fallbackFlatRateHr = Number(raw.fallbackFlatRateHr);
      } else if (Number.isFinite(Number(raw.rateUsdPerHour))) {
        this.fallbackFlatRateHr = Number(raw.rateUsdPerHour);
      }
      if (typeof raw.useAutoGpuPricing === 'boolean') this.useAutoGpuPricing = raw.useAutoGpuPricing;
      if (Number.isFinite(Number(raw.discountVsVastPct))) this.discountVsVastPct = Number(raw.discountVsVastPct);
      if (raw.enrollMode === 'whitelist' || raw.enrollMode === 'auto_community') this.enrollMode = raw.enrollMode;

      if (Array.isArray(raw.workers)) {
        for (const w of raw.workers) {
          if (w && w.worker) {
            this.workers.set(String(w.worker).toLowerCase(), {
              enrolled: false,
              tag: '',
              vramTotalMib: 0,
              customRateHr: null,
              customMonthlyCap: null,
              ...w,
            });
          }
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
        schema: 'magma-uptime-stipend/v2',
        updatedAtSecs: Math.floor(Date.now() / 1000),
        currency: this.currency,
        fleetMonthlyBudget: this.fleetMonthlyBudget,
        perWorkerMonthlyCap: this.perWorkerMonthlyCap,
        fallbackFlatRateHr: this.fallbackFlatRateHr,
        discountVsVastPct: this.discountVsVastPct,
        useAutoGpuPricing: this.useAutoGpuPricing,
        enrollMode: this.enrollMode,
        intervalSecs: this.intervalSecs,
        workers: [...this.workers.values()],
        payouts: this.payouts.slice(-200),
      };
      fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    } catch {}
  }

  updateConfig({
    currency,
    fleetMonthlyBudget,
    perWorkerMonthlyCap,
    rateUsdPerHour,
    monthlyCapUsd,
    discountVsVastPct,
    useAutoGpuPricing,
    enrollMode,
  } = {}) {
    if (currency === 'EUR' || currency === 'USD') {
      this.currency = currency;
    }
    if (Number.isFinite(Number(fleetMonthlyBudget))) {
      this.fleetMonthlyBudget = Math.max(0, Math.min(10000, Number(fleetMonthlyBudget)));
    }
    const nextWorkerCap = perWorkerMonthlyCap !== undefined ? perWorkerMonthlyCap : monthlyCapUsd;
    if (Number.isFinite(Number(nextWorkerCap))) {
      this.perWorkerMonthlyCap = Math.max(0, Math.min(1000, Number(nextWorkerCap)));
    }
    if (Number.isFinite(Number(rateUsdPerHour))) {
      this.fallbackFlatRateHr = Math.max(0, Math.min(5.0, Number(rateUsdPerHour)));
    }
    if (Number.isFinite(Number(discountVsVastPct))) {
      this.discountVsVastPct = Math.max(0, Math.min(80, Number(discountVsVastPct)));
    }
    if (typeof useAutoGpuPricing === 'boolean') {
      this.useAutoGpuPricing = useAutoGpuPricing;
    }
    if (enrollMode === 'whitelist' || enrollMode === 'auto_community') {
      this.enrollMode = enrollMode;
    }
    this._save();
    return {
      currency: this.currency,
      currency_symbol: this._currencySymbol(),
      fleet_monthly_budget: this.fleetMonthlyBudget,
      per_worker_monthly_cap: this.perWorkerMonthlyCap,
      monthly_cap_usd: this.perWorkerMonthlyCap,
      rate_usd_hr: this.fallbackFlatRateHr,
      discount_vs_vast_pct: this.discountVsVastPct,
      use_auto_gpu_pricing: this.useAutoGpuPricing,
      enroll_mode: this.enrollMode,
      interval_secs: this.intervalSecs,
    };
  }

  _getOrCreate(workerAddr, gpu = 'NVIDIA GPU', vramTotalMib = 0, transportMode = '') {
    const worker = String(workerAddr || '').trim();
    const key = worker.toLowerCase();
    let rec = this.workers.get(key);
    if (!rec) {
      // In 'auto_community' mode, outbound reverse-ws gamers auto-enroll; direct-http (e.g. Vast.ai) stays excluded!
      const autoEnrolled = this.enrollMode === 'auto_community' && transportMode === 'reverse-ws';
      rec = {
        worker,
        gpu: String(gpu || 'NVIDIA GPU').slice(0, 80),
        vramTotalMib: Math.max(0, Number(vramTotalMib || 0)),
        transportMode: String(transportMode || ''),
        enrolled: autoEnrolled,
        tag: transportMode === 'direct-http' ? 'Self-Hosted / Vast.ai' : autoEnrolled ? 'Founding Gamer' : '',
        customRateHr: null,
        customMonthlyCap: null,
        passedChecks: 0,
        failedChecks: 0,
        verifiedMinutes: 0,
        accruedUsd: 0,
        paidUsd: 0,
        lastCheckSecs: 0,
        lastTokPerSec: 0,
        lastElapsedMs: 0,
        lastStatus: autoEnrolled ? 'pending' : 'excluded',
        lastReason: autoEnrolled ? '' : 'Not enrolled in Host Stipend Budget (Standard 80% CU)',
      };
      this.workers.set(key, rec);
    } else {
      if (gpu) rec.gpu = String(gpu).slice(0, 80);
      if (Number(vramTotalMib || 0) > 0) rec.vramTotalMib = Number(vramTotalMib);
      if (transportMode) rec.transportMode = String(transportMode);
    }
    return rec;
  }

  /**
   * Explicitly enrolls or excludes a specific worker from the Host Stipend Budget
   * (e.g., keep Vast.ai H24 node excluded while enrolling specific community GPUs).
   */
  setWorkerEnrollment({
    worker,
    enrolled,
    gpu = '',
    vramTotalMib = 0,
    transportMode = '',
    tag,
    customRateHr,
    customMonthlyCap,
  } = {}) {
    const addr = String(worker || '').trim();
    if (!addr) return { ok: false, status: 400, error: 'Missing worker address.' };
    const rec = this._getOrCreate(addr, gpu || 'NVIDIA GPU', vramTotalMib, transportMode);
    if (typeof enrolled === 'boolean') {
      rec.enrolled = enrolled;
      if (!enrolled) {
        rec.lastStatus = 'excluded';
        rec.lastReason = 'Excluded from Host Stipend Budget (Self-Hosted / Vast.ai)';
      } else if (rec.lastStatus === 'excluded') {
        rec.lastStatus = 'pending';
        rec.lastReason = 'Enrolled in Host Stipend Budget';
      }
    }
    if (typeof tag === 'string') {
      rec.tag = tag.trim().slice(0, 60);
    }
    if (customRateHr === null || customRateHr === '') {
      rec.customRateHr = null;
    } else if (customRateHr !== undefined && Number.isFinite(Number(customRateHr)) && Number(customRateHr) >= 0) {
      rec.customRateHr = Math.min(5.0, Number(customRateHr));
    }
    if (customMonthlyCap === null || customMonthlyCap === '') {
      rec.customMonthlyCap = null;
    } else if (
      customMonthlyCap !== undefined &&
      Number.isFinite(Number(customMonthlyCap)) &&
      Number(customMonthlyCap) >= 0
    ) {
      rec.customMonthlyCap = Math.min(1000, Number(customMonthlyCap));
    }
    this._save();
    return { ok: true, summary: this.getWorkerSummary(addr, { gpu: rec.gpu, vramTotalMib: rec.vramTotalMib }) };
  }

  isWorkerEnrolled(workerAddr, { transportMode = '' } = {}) {
    const key = String(workerAddr || '').trim().toLowerCase();
    const rec = this.workers.get(key);
    if (rec) return Boolean(rec.enrolled);
    return this.enrollMode === 'auto_community' && transportMode === 'reverse-ws';
  }

  getTotalFleetAccrued() {
    let total = 0;
    for (const r of this.workers.values()) {
      total += Number(r.accruedUsd || 0);
    }
    return Number(total.toFixed(4));
  }

  resolveWorkerPricing(recOrInfo) {
    const tierInfo = evaluateGpuStipendTier({
      gpu: recOrInfo?.gpu || '',
      vramTotalMib: recOrInfo?.vramTotalMib || 0,
      currency: this.currency,
      discountPct: this.discountVsVastPct,
    });
    const effectiveRateHr =
      recOrInfo && recOrInfo.customRateHr !== null && Number.isFinite(Number(recOrInfo.customRateHr))
        ? Number(recOrInfo.customRateHr)
        : this.useAutoGpuPricing
          ? tierInfo.magma_rate_hr
          : this.fallbackFlatRateHr;
    const effectiveWorkerCap =
      recOrInfo && recOrInfo.customMonthlyCap !== null && Number.isFinite(Number(recOrInfo.customMonthlyCap))
        ? Number(recOrInfo.customMonthlyCap)
        : this.perWorkerMonthlyCap;
    return {
      ...tierInfo,
      effective_rate_hr: Number(effectiveRateHr.toFixed(4)),
      effective_worker_cap: Number(effectiveWorkerCap.toFixed(2)),
    };
  }

  /**
   * Evaluates and records a live spot-check result.
   * Respects:
   *  1. Hybrid Whitelist (`rec.enrolled` must be true to draw stipend funds)
   *  2. Anti-Sybil thresholds (`tokPerSec >= minTokPerSec`, `elapsedMs <= maxLatencyMs`)
   *  3. Double Cap (`perWorkerMonthlyCap` AND `fleetMonthlyBudget`)
   */
  recordCheckResult({
    worker,
    gpu = 'NVIDIA GPU',
    vramTotalMib = 0,
    transportMode = '',
    passed = false,
    tokPerSec = 0,
    elapsedMs = 0,
    reason = '',
    creditMinutes = this.intervalSecs / 60,
    nowSecs = Math.floor(Date.now() / 1000),
  }) {
    const addr = String(worker || '').trim();
    if (!addr) return { ok: false, error: 'Missing worker address' };
    const rec = this._getOrCreate(addr, gpu, vramTotalMib, transportMode);
    const speedOk = Number(tokPerSec || 0) >= this.minTokPerSec;
    const latencyOk = Number(elapsedMs || 0) > 0 && Number(elapsedMs || 0) <= this.maxLatencyMs;
    const verified = Boolean(passed && speedOk && latencyOk);

    rec.lastCheckSecs = nowSecs;
    rec.lastTokPerSec = Number(Number(tokPerSec || 0).toFixed(1));
    rec.lastElapsedMs = Math.max(0, Math.round(Number(elapsedMs || 0)));

    let creditedUsd = 0;
    if (!rec.enrolled) {
      rec.lastStatus = 'excluded';
      rec.lastReason = 'Excluded from Host Stipend Budget (Self-Hosted / Standard 80% CU)';
      this._save();
      return {
        ok: true,
        verified,
        enrolled: false,
        credited_usd: 0,
        summary: this.getWorkerSummary(addr),
      };
    }

    if (verified) {
      rec.passedChecks += 1;
      const mins = Math.max(1, Number(creditMinutes || 15));
      rec.verifiedMinutes = Number((rec.verifiedMinutes + mins).toFixed(2));
      const pricing = this.resolveWorkerPricing(rec);
      const rawDelta = (mins / 60) * pricing.effective_rate_hr;
      const workerRemaining = Math.max(0, pricing.effective_worker_cap - rec.accruedUsd);
      const fleetRemaining = Math.max(0, this.fleetMonthlyBudget - this.getTotalFleetAccrued());
      const effectiveRoom = Math.min(workerRemaining, fleetRemaining);
      creditedUsd = Number(Math.min(rawDelta, effectiveRoom).toFixed(4));
      rec.accruedUsd = Number((rec.accruedUsd + creditedUsd).toFixed(4));
      if (fleetRemaining <= 0) {
        rec.lastStatus = 'fleet_budget_reached';
        rec.lastReason = `Host monthly budget reached (${this._currencySymbol()}${this.fleetMonthlyBudget})`;
      } else if (workerRemaining <= 0) {
        rec.lastStatus = 'capped';
        rec.lastReason = `Per-worker monthly cap reached (${this._currencySymbol()}${pricing.effective_worker_cap})`;
      } else {
        rec.lastStatus = 'verified';
        rec.lastReason = `spot-check passed (${pricing.tier} • ${this._currencySymbol()}${pricing.effective_rate_hr}/h)`;
      }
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
      enrolled: true,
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
    const amt =
      amountUsd !== undefined && Number.isFinite(Number(amountUsd)) && Number(amountUsd) > 0
        ? Math.min(unpaid, Number(amountUsd))
        : unpaid;
    if (amt <= 0) {
      return { ok: false, status: 400, error: 'No unpaid stipend balance for this worker.' };
    }
    rec.paidUsd = Number((rec.paidUsd + amt).toFixed(4));
    const payout = {
      worker: rec.worker,
      amount_usd: Number(amt.toFixed(4)),
      currency: this.currency,
      tx_ref: String(txRef || 'manual-payout').slice(0, 120),
      paid_at_secs: Math.floor(Date.now() / 1000),
    };
    this.payouts.push(payout);
    this._save();
    return { ok: true, payout, summary: this.getWorkerSummary(rec.worker) };
  }

  getWorkerSummary(workerAddr, { gpu = '', vramTotalMib = 0, transportMode = '' } = {}) {
    const key = String(workerAddr || '').trim().toLowerCase();
    const rec = this.workers.get(key);
    const fleetAccrued = this.getTotalFleetAccrued();
    const fleetRemaining = Math.max(0, Number((this.fleetMonthlyBudget - fleetAccrued).toFixed(4)));
    const pricing = this.resolveWorkerPricing(
      rec || { gpu, vramTotalMib, customRateHr: null, customMonthlyCap: null }
    );
    const sym = this._currencySymbol();

    if (!rec) {
      const enrolled = this.enrollMode === 'auto_community' && transportMode === 'reverse-ws';
      return {
        worker: String(workerAddr || ''),
        gpu: gpu || 'NVIDIA GPU',
        vram_total_mib: Number(vramTotalMib || 0),
        enrolled,
        tag: '',
        tier: pricing.tier,
        tier_label: pricing.label,
        vast_ref_hr: pricing.vast_ref_hr,
        currency: this.currency,
        currency_symbol: sym,
        verified_hours: 0,
        passed_checks: 0,
        failed_checks: 0,
        accrued_usd: 0,
        paid_usd: 0,
        unpaid_usd: 0,
        rate_usd_hr: pricing.effective_rate_hr,
        monthly_cap_usd: pricing.effective_worker_cap,
        fleet_monthly_budget: this.fleetMonthlyBudget,
        fleet_remaining_budget: fleetRemaining,
        last_status: enrolled ? 'pending' : 'excluded',
        last_reason: enrolled ? '' : 'Standard 80% CU mode (not enrolled in Host Stipend Budget)',
        last_check_secs: 0,
        payouts: [],
      };
    }

    const unpaid = Math.max(0, Number((rec.accruedUsd - rec.paidUsd).toFixed(4)));
    const workerPayouts = this.payouts
      .filter((p) => String(p.worker || '').toLowerCase() === key)
      .slice(-10)
      .reverse();
    return {
      worker: rec.worker,
      gpu: rec.gpu,
      vram_total_mib: rec.vramTotalMib || 0,
      transport_mode: rec.transportMode || '',
      enrolled: Boolean(rec.enrolled),
      tag: rec.tag || '',
      tier: pricing.tier,
      tier_label: pricing.label,
      vast_ref_hr: pricing.vast_ref_hr,
      currency: this.currency,
      currency_symbol: sym,
      verified_hours: Number((rec.verifiedMinutes / 60).toFixed(2)),
      passed_checks: rec.passedChecks,
      failed_checks: rec.failedChecks,
      accrued_usd: Number(rec.accruedUsd.toFixed(4)),
      paid_usd: Number(rec.paidUsd.toFixed(4)),
      unpaid_usd: unpaid,
      rate_usd_hr: pricing.effective_rate_hr,
      monthly_cap_usd: pricing.effective_worker_cap,
      fleet_monthly_budget: this.fleetMonthlyBudget,
      fleet_remaining_budget: fleetRemaining,
      last_status: rec.enrolled ? rec.lastStatus : 'excluded',
      last_reason: rec.lastReason,
      last_tok_per_sec: rec.lastTokPerSec,
      last_check_secs: rec.lastCheckSecs,
      payouts: workerPayouts,
    };
  }

  getFleetSummary() {
    const list = [...this.workers.values()].map((r) => this.getWorkerSummary(r.worker));
    const totalVerifiedHours = Number(list.reduce((a, w) => a + w.verified_hours, 0).toFixed(2));
    const totalAccruedUsd = Number(list.reduce((a, w) => a + w.accrued_usd, 0).toFixed(4));
    const totalUnpaidUsd = Number(list.reduce((a, w) => a + w.unpaid_usd, 0).toFixed(4));
    const fleetRemaining = Math.max(0, Number((this.fleetMonthlyBudget - totalAccruedUsd).toFixed(4)));
    const enrolledCount = list.filter((w) => w.enrolled).length;
    const foundingSlots =
      this.perWorkerMonthlyCap > 0 ? Math.floor(this.fleetMonthlyBudget / this.perWorkerMonthlyCap) : 0;

    return {
      currency: this.currency,
      currency_symbol: this._currencySymbol(),
      fleet_monthly_budget: this.fleetMonthlyBudget,
      fleet_remaining_budget: fleetRemaining,
      per_worker_monthly_cap: this.perWorkerMonthlyCap,
      founding_slots: foundingSlots,
      enrolled_count: enrolledCount,
      enroll_mode: this.enrollMode,
      use_auto_gpu_pricing: this.useAutoGpuPricing,
      discount_vs_vast_pct: this.discountVsVastPct,
      rate_usd_hr: this.fallbackFlatRateHr,
      monthly_cap_usd: this.perWorkerMonthlyCap,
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
