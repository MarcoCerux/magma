/**
 * Magma Zero-Deficit Freemium Growth Pool Engine (KZ-021b / Opzione A+)
 *
 * Pure zero-dependency ESM module (uses only `node:crypto`), 100% unit-testable without GPU/QVAC.
 * Implements:
 *  - IP subnet derivation (IPv4 /24, IPv6 /48, loopback)
 *  - Free Tier Class S/M model gating (`mult <= 4`)
 *  - Sliding-window Fair-Use Rate Limiter (20 req/hr, max 512 tokens, 4,000 prompt chars)
 *  - Anti-self-farming, non-steerable HMAC-SHA256 Free-Tier Worker Selector
 *  - Zero-PII signed HMAC-SHA256 attribution cookies (`magma_free_ref`, 7-day TTL)
 *  - Free-Tier Compute & Conversion Attribution Ledger (70% Free CU / 30% Conversion Bonus, <= 5% cap, 90d wallet dedup)
 */
import crypto from 'node:crypto';

export const FREE_REF_TTL_SECS = 7 * 86400; // 604800s (7 days)
export const CONVERSION_WALLET_DEDUP_SECS = 90 * 86400; // 90 days
export const MAX_CONVERSION_BONUS_PCT = 0.05; // 5% cap of Pass price
export const FREE_COMPUTE_SPLIT_BPS = 7000; // 70% Free CU
export const FREE_CONVERSION_SPLIT_BPS = 3000; // 30% Conversion Bonus

/**
 * Derives a privacy-preserving coarse subnet key:
 * - Loopback (`127.x.x.x`, `::1`, `localhost`) -> `'loopback'`
 * - IPv4 -> `/24` (e.g. `203.0.113.0/24`)
 * - IPv6 -> `/48` (e.g. `2001:0db8:85a3::/48`)
 */
export function deriveIpSubnet(ip) {
  let raw = String(ip || '').trim().toLowerCase();
  if (!raw) return 'loopback';

  // Strip IPv6 brackets and optional port if present
  if (raw.startsWith('[')) {
    const endBracket = raw.indexOf(']');
    if (endBracket > 0) raw = raw.slice(1, endBracket);
  }
  if (raw.startsWith('::ffff:')) {
    raw = raw.slice(7);
  }
  const pctIdx = raw.indexOf('%');
  if (pctIdx >= 0) raw = raw.slice(0, pctIdx);

  if (raw === '::1' || raw === 'localhost' || raw === '127.0.0.1' || raw.startsWith('127.')) {
    return 'loopback';
  }

  // IPv4 check (strip optional :port)
  const ipv4Candidate = raw.includes(':') && raw.split(':').length === 2 ? raw.split(':')[0] : raw;
  const v4Parts = ipv4Candidate.split('.');
  if (
    v4Parts.length === 4 &&
    v4Parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 255)
  ) {
    if (Number(v4Parts[0]) === 127) return 'loopback';
    return `${Number(v4Parts[0])}.${Number(v4Parts[1])}.${Number(v4Parts[2])}.0/24`;
  }

  // IPv6 check -> expand to 8 hextets and take /48 (first 3 hextets)
  if (raw.includes(':')) {
    const [leftRaw, rightRaw] = raw.split('::');
    const left = leftRaw ? leftRaw.split(':').filter(Boolean) : [];
    const right = rightRaw ? rightRaw.split(':').filter(Boolean) : [];
    const missing = Math.max(0, 8 - (left.length + right.length));
    const full = [...left, ...Array(missing).fill('0'), ...right]
      .slice(0, 8)
      .map((h) => h.padStart(4, '0'));
    if (full.length === 8 && full.every((h) => /^[0-9a-f]{4}$/.test(h))) {
      if (full.slice(0, 7).every((h) => h === '0000') && full[7] === '0001') {
        return 'loopback';
      }
      return `${full[0]}:${full[1]}:${full[2]}::/48`;
    }
  }

  return 'unknown';
}

/**
 * Returns true ONLY for Class S/M models (`mult <= 4`).
 * Class L (12x) and Class XL (30x) require a paid Pass (HTTP 402).
 */
export function isFreeTierModel(modelMeta) {
  if (!modelMeta || typeof modelMeta !== 'object') return false;
  const mult = Number(modelMeta.mult);
  return Number.isFinite(mult) && mult > 0 && mult <= 4;
}

/**
 * Fair-Use Sliding-Window Rate Limiter for Free Tier.
 * Enforces hourly turn quota (per subnet & per session), prompt length cap,
 * max output tokens cap, and Class S/M model gating.
 */
export class FairUseRateLimiter {
  constructor({ maxPerHour = 20, maxTokens = 512, maxPromptChars = 4000 } = {}) {
    this.maxPerHour = Math.max(1, Math.floor(Number(maxPerHour) || 20));
    this.maxTokens = Math.max(16, Math.floor(Number(maxTokens) || 512));
    this.maxPromptChars = Math.max(64, Math.floor(Number(maxPromptChars) || 4000));
    this.windowMs = 3600 * 1000;
    this.ipBuckets = new Map();
    this.sessionBuckets = new Map();
  }

  _pruneBucket(map, key, nowMs) {
    if (!key) return [];
    const cutoff = nowMs - this.windowMs;
    const prev = map.get(key) || [];
    const kept = prev.filter((ts) => ts > cutoff);
    if (kept.length === 0) {
      map.delete(key);
    } else if (kept.length !== prev.length) {
      map.set(key, kept);
    }
    return kept;
  }

  peekStatus({ ipSubnet = 'unknown', sessionId = '', nowMs = Date.now() } = {}) {
    const ipKey = String(ipSubnet || 'unknown');
    const sidKey = String(sessionId || '').trim();
    const ipHits = this._pruneBucket(this.ipBuckets, ipKey, nowMs);
    const sidHits = sidKey ? this._pruneBucket(this.sessionBuckets, sidKey, nowMs) : [];

    const ipCount = ipHits.length;
    const sidCount = sidHits.length;
    const used = Math.max(ipCount, sidCount);
    const remaining = Math.max(0, this.maxPerHour - used);

    let oldestRelevant = 0;
    if (ipCount >= sidCount && ipHits.length > 0) oldestRelevant = ipHits[0];
    else if (sidHits.length > 0) oldestRelevant = sidHits[0];

    const resetAtSecs = oldestRelevant > 0
      ? Math.ceil((oldestRelevant + this.windowMs) / 1000)
      : Math.ceil((nowMs + this.windowMs) / 1000);

    return {
      used,
      remaining,
      limit: this.maxPerHour,
      maxTokens: this.maxTokens,
      maxPromptChars: this.maxPromptChars,
      resetAtSecs,
    };
  }

  checkAndConsume({
    ipSubnet = 'unknown',
    sessionId = '',
    modelMeta = null,
    requestedMaxTokens = null,
    promptLen = 0,
    nowMs = Date.now(),
  } = {}) {
    const status = this.peekStatus({ ipSubnet, sessionId, nowMs });

    if (modelMeta && !isFreeTierModel(modelMeta)) {
      return {
        ok: false,
        status: 402,
        upgrade_required: true,
        remaining: status.remaining,
        limit: status.limit,
        resetAtSecs: status.resetAtSecs,
        error: `Model '${modelMeta.id || 'requested'}' (${modelMeta.classLabel || 'Class L/XL'}) requires a paid Magma Pass. Free Tier supports Class S/M models only.`,
      };
    }

    const safePromptLen = Number(promptLen || 0);
    if (!Number.isFinite(safePromptLen) || safePromptLen <= 0) {
      return {
        ok: false,
        status: 400,
        upgrade_required: false,
        remaining: status.remaining,
        limit: status.limit,
        resetAtSecs: status.resetAtSecs,
        error: 'Prompt cannot be empty.',
      };
    }
    if (safePromptLen > this.maxPromptChars) {
      return {
        ok: false,
        status: 400,
        upgrade_required: true,
        remaining: status.remaining,
        limit: status.limit,
        resetAtSecs: status.resetAtSecs,
        error: `Prompt length (${safePromptLen} chars) exceeds Free Tier limit (${this.maxPromptChars} chars). Upgrade to Starter Pass for full context.`,
      };
    }

    if (status.used >= this.maxPerHour) {
      const retryAfterSecs = Math.max(1, status.resetAtSecs - Math.floor(nowMs / 1000));
      return {
        ok: false,
        status: 429,
        upgrade_required: true,
        retry_after_secs: retryAfterSecs,
        remaining: 0,
        limit: this.maxPerHour,
        resetAtSecs: status.resetAtSecs,
        error: `Free Tier hourly limit reached (${this.maxPerHour}/${this.maxPerHour}). Upgrade to Starter 10 USDt (200,000 CU).`,
      };
    }

    const ipKey = String(ipSubnet || 'unknown');
    const ipHits = this.ipBuckets.get(ipKey) || [];
    ipHits.push(nowMs);
    this.ipBuckets.set(ipKey, ipHits);

    const sidKey = String(sessionId || '').trim();
    if (sidKey) {
      const sidHits = this.sessionBuckets.get(sidKey) || [];
      sidHits.push(nowMs);
      this.sessionBuckets.set(sidKey, sidHits);
    }

    const reqMax = Number(requestedMaxTokens);
    const effectiveMaxTokens =
      Number.isFinite(reqMax) && reqMax > 0
        ? Math.min(this.maxTokens, Math.floor(reqMax))
        : this.maxTokens;

    const remaining = Math.max(0, this.maxPerHour - (status.used + 1));
    const resetAtSecs = Math.ceil((ipHits[0] + this.windowMs) / 1000);

    return {
      ok: true,
      status: 200,
      remaining,
      limit: this.maxPerHour,
      effectiveMaxTokens,
      resetAtSecs,
    };
  }
}

/**
 * Anti-self-farming, non-steerable Free Tier Worker Selector.
 * - Forbids explicit `preferredWorker` steering (returns HTTP 400).
 * - Filters healthy, AC-powered, non-stale, cool, free-slot peers supporting `modelId`.
 * - Excludes peers sharing `clientSubnet` or `clientFingerprint` (unless `allowLocalhostSelfRoute && clientSubnet === 'loopback'`).
 * - Selects winner via HMAC-SHA256(`serverSecret`, `${serverNonce}|${epochMin}|${peer.worker.toLowerCase()}`).
 */
export function selectFreeTierWorker(
  peers,
  {
    modelId,
    clientSubnet = 'unknown',
    clientFingerprint = '',
    preferredWorker = '',
    serverSecret = '',
    serverNonce = '',
    nowSecs = Math.floor(Date.now() / 1000),
    ttlSecs = 45,
    maxTempC = 78,
    allowLocalhostSelfRoute = false,
  } = {}
) {
  if (preferredWorker && String(preferredWorker).trim()) {
    return {
      ok: false,
      status: 400,
      error: 'preferred_worker steering is forbidden on free tier',
    };
  }

  const list = Array.isArray(peers) ? peers : [];
  const normClientSubnet = String(clientSubnet || 'unknown').trim().toLowerCase();
  const normClientFp = String(clientFingerprint || '').trim();
  const loopbackSelfAllowed = Boolean(allowLocalhostSelfRoute && normClientSubnet === 'loopback');

  const eligible = [];
  for (const peer of list) {
    if (!peer || typeof peer !== 'object' || !peer.worker) continue;
    if (peer.quarantined) continue;
    if (peer.ac_power === false) continue;

    const lastSeen = Number(peer.last_seen_secs ?? peer.lastSeenSecs ?? nowSecs);
    const ageSecs = Number(nowSecs) - lastSeen;
    if (!Number.isFinite(ageSecs) || ageSecs > Number(ttlSecs)) continue;

    if (Number(peer.temp_c ?? 0) > Number(maxTempC)) continue;

    const activeJobs = Number(peer.active_jobs || 0);
    const maxConcurrent = Math.max(1, Number(peer.max_concurrent_jobs || 1));
    if (activeJobs >= maxConcurrent) continue;

    if (!Array.isArray(peer.eligible_models) || !peer.eligible_models.includes(modelId)) continue;

    const peerSubnet = String(peer.peer_subnet || (peer.is_local ? 'loopback' : 'unknown'))
      .trim()
      .toLowerCase();
    if (normClientSubnet !== 'unknown' && peerSubnet === normClientSubnet && !loopbackSelfAllowed) {
      continue;
    }

    const peerFp = String(peer.hardware_fingerprint || '').trim();
    if (normClientFp && peerFp && peerFp === normClientFp && !loopbackSelfAllowed) {
      continue;
    }

    eligible.push(peer);
  }

  if (eligible.length === 0) {
    return {
      ok: false,
      status: 503,
      error: 'No eligible free-tier worker available for requested model (anti-self-farming & thermal/load checks applied).',
    };
  }

  const epochMin = Math.floor(Number(nowSecs) / 60);
  const secretKey = String(serverSecret || 'magma-free-routing-secret');
  const nonceStr = String(serverNonce || '');

  let winner = null;
  let winnerDigest = null;
  for (const peer of eligible) {
    const digest = crypto
      .createHmac('sha256', secretKey)
      .update(`${nonceStr}|${epochMin}|${String(peer.worker).trim().toLowerCase()}`)
      .digest();
    if (!winnerDigest || Buffer.compare(digest, winnerDigest) < 0) {
      winnerDigest = digest;
      winner = peer;
    }
  }

  return {
    ok: true,
    status: 200,
    worker: winner,
    candidates_count: eligible.length,
    selection_epoch_min: epochMin,
  };
}

/**
 * Signs a zero-PII `magma_free_ref` attribution cookie payload with HMAC-SHA256.
 * Schema: `{ sid, iat, exp, w: [[workerAddr, cu], ...] }` (TTL default 7 days = 604800s).
 */
export function signFreeRefCookie(secret, payload = {}) {
  const secretStr = String(secret || '');
  if (!secretStr) {
    throw new Error('HMAC secret is required to sign magma_free_ref cookie.');
  }
  const nowSecs = Math.floor(Date.now() / 1000);
  const iat = Number.isFinite(Number(payload.iat)) ? Math.floor(Number(payload.iat)) : nowSecs;
  const exp = Number.isFinite(Number(payload.exp))
    ? Math.floor(Number(payload.exp))
    : iat + FREE_REF_TTL_SECS;

  const cleanWorkers = Array.isArray(payload.w)
    ? payload.w
        .filter((entry) => Array.isArray(entry) && typeof entry[0] === 'string' && Number(entry[1]) > 0)
        .slice(0, 16)
        .map(([addr, cu]) => [addr.trim(), Math.round(Number(cu))])
    : [];

  const cleanPayload = {
    sid: String(payload.sid || crypto.randomBytes(12).toString('hex')).slice(0, 64),
    iat,
    exp,
    w: cleanWorkers,
  };

  const encoded = Buffer.from(JSON.stringify(cleanPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secretStr).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed `magma_free_ref` cookie token (HMAC-SHA256 + timingSafeEqual + TTL).
 */
export function verifyFreeRefCookie(secret, token, nowSecs = Math.floor(Date.now() / 1000)) {
  const secretStr = String(secret || '');
  if (!secretStr || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'malformed_token' };
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'malformed_token' };
  }

  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', secretStr).update(encoded).digest('base64url');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'invalid_json' };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.sid !== 'string' ||
    !Number.isFinite(Number(parsed.exp)) ||
    !Array.isArray(parsed.w)
  ) {
    return { valid: false, reason: 'invalid_payload_schema' };
  }

  if (Number(nowSecs) > Number(parsed.exp)) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true, payload: parsed };
}

/**
 * Free-Tier Compute & Conversion Attribution Ledger (Opzione A+):
 * - Tracks verified Free CU served per worker (70% pool share)
 * - Tracks anti-self-referral conversions (30% pool share, <= 5% of Pass price cap, 90d wallet dedup)
 * - Produces deterministic settlement arrays + SHA-256 `epochProofRoot` (bytes32) for `settleFreeTierPool(...)`
 */
export class FreeTierLedger {
  constructor() {
    this.freeCuByWorker = new Map();
    this.conversionByWorker = new Map();
    this.convertedSubscribers = new Map();
    this.totalConversions = 0;
  }

  recordFreeCu(worker, cu) {
    const addr = String(worker || '').trim();
    const key = addr.toLowerCase();
    const amount = Math.round(Number(cu || 0));
    if (!addr || !Number.isFinite(amount) || amount <= 0) return 0;

    const existing = this.freeCuByWorker.get(key) || { address: addr, cu: 0 };
    existing.cu += amount;
    this.freeCuByWorker.set(key, existing);
    return existing.cu;
  }

  recordConversion({
    subscriber,
    subscriberSubnet = '',
    attributedWorkers = [],
    passPriceMicro = 10_000_000,
    workerSubnets = null,
    nowSecs = Math.floor(Date.now() / 1000),
  } = {}) {
    const subAddr = String(subscriber || '').trim();
    const subKey = subAddr.toLowerCase();
    if (!subAddr) {
      return { attributed: false, reason: 'missing_subscriber' };
    }

    // Anti-Sybil: deduplicate converting wallet for 90 days
    const lastConverted = this.convertedSubscribers.get(subKey);
    if (lastConverted !== undefined && Number(nowSecs) - lastConverted < CONVERSION_WALLET_DEDUP_SECS) {
      return { attributed: false, reason: 'duplicate_subscriber_90d' };
    }

    const normSubSubnet = String(subscriberSubnet || '').trim().toLowerCase();
    const subnetLookup = workerSubnets instanceof Map ? workerSubnets : null;

    // Aggregate valid non-self workers
    const filtered = new Map();
    let totalAttributedCu = 0;
    for (const entry of Array.isArray(attributedWorkers) ? attributedWorkers : []) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const wAddr = String(entry[0] || '').trim();
      const wKey = wAddr.toLowerCase();
      const wCu = Math.round(Number(entry[1] || 0));
      if (!wAddr || !Number.isFinite(wCu) || wCu <= 0) continue;

      // Anti-self-referral #1: subscriber cannot be the same wallet as worker
      if (wKey === subKey) continue;

      // Anti-self-referral #2: block same non-loopback subnet
      if (normSubSubnet && normSubSubnet !== 'unknown' && subnetLookup) {
        const wSubnet = String(subnetLookup.get(wKey) || '').trim().toLowerCase();
        if (wSubnet && wSubnet === normSubSubnet) continue;
      }

      const prev = filtered.get(wKey) || { address: wAddr, cu: 0 };
      prev.cu += wCu;
      filtered.set(wKey, prev);
      totalAttributedCu += wCu;
    }

    if (filtered.size === 0 || totalAttributedCu <= 0) {
      return { attributed: false, reason: 'no_eligible_non_self_workers' };
    }

    // Cap conversion bonus weight <= 5% of Pass price (in micro-USDt)
    const safePassPrice = Math.max(0, Math.floor(Number(passPriceMicro || 0)));
    const maxBonusMicro = Math.max(1, Math.floor(safePassPrice * MAX_CONVERSION_BONUS_PCT));

    const entries = [...filtered.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let distributed = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const [wKey, info] = entries[i];
      const share =
        i === entries.length - 1
          ? Math.max(1, maxBonusMicro - distributed)
          : Math.max(1, Math.floor((maxBonusMicro * info.cu) / totalAttributedCu));
      distributed += share;

      const conv = this.conversionByWorker.get(wKey) || { address: info.address, points: 0, conversions: 0 };
      conv.points += share;
      conv.conversions += 1;
      this.conversionByWorker.set(wKey, conv);
    }

    this.convertedSubscribers.set(subKey, Number(nowSecs));
    this.totalConversions += 1;

    return {
      attributed: true,
      max_bonus_micro: maxBonusMicro,
      workers_credited: entries.length,
    };
  }

  computeSettlementPayload() {
    const computeEntries = [...this.freeCuByWorker.entries()]
      .filter(([, v]) => v.cu > 0)
      .sort((a, b) => a[0].localeCompare(b[0]));
    const conversionEntries = [...this.conversionByWorker.entries()]
      .filter(([, v]) => v.points > 0)
      .sort((a, b) => a[0].localeCompare(b[0]));

    const computeWorkers = computeEntries.map(([, v]) => v.address);
    const computeWeights = computeEntries.map(([, v]) => v.cu);
    const conversionWorkers = conversionEntries.map(([, v]) => v.address);
    const conversionWeights = conversionEntries.map(([, v]) => v.points);

    const totalFreeCu = computeWeights.reduce((acc, v) => acc + v, 0);
    const totalConversionPoints = conversionWeights.reduce((acc, v) => acc + v, 0);

    const proofCanonical = JSON.stringify({
      version: 'magma-free-tier:v1',
      compute_split_bps: FREE_COMPUTE_SPLIT_BPS,
      conversion_split_bps: FREE_CONVERSION_SPLIT_BPS,
      computeWorkers,
      computeWeights,
      conversionWorkers,
      conversionWeights,
    });
    const epochProofRoot = '0x' + crypto.createHash('sha256').update(proofCanonical).digest('hex');

    // Merge worker table summary for Operator UI
    const allKeys = new Set([...computeEntries.map(([k]) => k), ...conversionEntries.map(([k]) => k)]);
    const workersSummary = [...allKeys].sort().map((k) => {
      const c = this.freeCuByWorker.get(k);
      const b = this.conversionByWorker.get(k);
      const freeCu = c ? c.cu : 0;
      const convPts = b ? b.points : 0;
      const cuSharePct = totalFreeCu > 0 ? Number(((freeCu / totalFreeCu) * 100).toFixed(2)) : 0;
      const convSharePct = totalConversionPoints > 0 ? Number(((convPts / totalConversionPoints) * 100).toFixed(2)) : 0;
      return {
        worker: (c && c.address) || (b && b.address) || k,
        free_cu: freeCu,
        conversion_points: convPts,
        conversions: b ? b.conversions : 0,
        compute_share_pct: cuSharePct,
        conversion_share_pct: convSharePct,
      };
    });

    return {
      computeWorkers,
      computeWeights,
      conversionWorkers,
      conversionWeights,
      epochProofRoot,
      summary: {
        total_free_cu: totalFreeCu,
        total_conversion_points: totalConversionPoints,
        total_conversions: this.totalConversions,
        compute_split_bps: FREE_COMPUTE_SPLIT_BPS,
        conversion_split_bps: FREE_CONVERSION_SPLIT_BPS,
        workers_count: workersSummary.length,
        workers: workersSummary,
      },
    };
  }

  resetEpoch() {
    this.freeCuByWorker.clear();
    this.conversionByWorker.clear();
  }
}
