/**
 * Magma Multi-Worker P2P Discovery, WDK Signed Heartbeats, Automatic Failover,
 * Anti-Sybil Telemetry Validation, Spot-Check Anti-Downgrade & Holepunch Blind Relay Abstraction.
 *
 * Pure ESM module — 100% unit-testable without GPU / QVAC runtime.
 * NEVER logs seed phrases or private keys.
 */
import { HDNodeWallet, verifyMessage } from 'ethers';

export const DEFAULT_HEARTBEAT_TTL_SECS = 180;
export const DEFAULT_MAX_CLOCK_SKEW_SECS = 120;
export const MAX_CONSUMER_TOK_PER_SEC = 2000;

/**
 * Generates the deterministic canonical EIP-191 payload string signed by every worker heartbeat.
 */
export function canonicalHeartbeatMessage(hb = {}) {
  const worker = String(hb.worker || '').trim().toLowerCase();
  const endpoint = String(hb.endpoint || '').trim();
  const gpu = String(hb.gpu || '').trim();
  const vramFreeMib = Number(hb.vram_free_mib ?? 0);
  const tempC = Number(hb.temp_c ?? 0);
  const acPower = hb.ac_power === undefined ? true : Boolean(hb.ac_power);
  const tokPerSec = Number(hb.tok_per_sec ?? 0);
  const modelsCsv = Array.isArray(hb.eligible_models)
    ? [...hb.eligible_models].map(String).sort().join(',')
    : '';
  const timestampSecs = Number(hb.timestamp_secs ?? 0);
  const nonce = Number(hb.nonce ?? 0);
  const transportMode = String(hb.transport_mode || 'direct-http').trim().toLowerCase();

  return `magma-hb:v1|${worker}|${endpoint}|${gpu}|${vramFreeMib}|${tempC}|${acPower}|${tokPerSec}|${modelsCsv}|${timestampSecs}|${nonce}|${transportMode}`;
}

/**
 * Derives the WDK BIP-39 / BIP-44 EVM wallet (`m/44'/60'/0'/0/{index}`) and signs
 * `canonicalHeartbeatMessage(payload)` with EIP-191 `personal_sign`.
 * Never logs or exposes the seed phrase or private key.
 */
export async function signWorkerHeartbeat({ seedPhrase, index = 3, payload = {} } = {}) {
  const normalizedSeed = typeof seedPhrase === 'string' ? seedPhrase.trim() : '';
  if (!normalizedSeed) {
    throw new Error('BIP-39 seed phrase is required to sign worker heartbeat.');
  }

  const safeIndex = Math.max(0, Number(index ?? 3));
  let wallet;
  try {
    wallet = HDNodeWallet.fromPhrase(normalizedSeed, undefined, `m/44'/60'/0'/0/${safeIndex}`);
  } catch {
    throw new Error('Invalid BIP-39 seed phrase for worker heartbeat signing.');
  }

  const finalPayload = {
    worker: payload.worker || wallet.address,
    endpoint: payload.endpoint || '',
    gpu: payload.gpu || 'NVIDIA GPU',
    vram_total_mib: Number(payload.vram_total_mib ?? 8192),
    vram_free_mib: Number(payload.vram_free_mib ?? 6000),
    temp_c: Number(payload.temp_c ?? 55),
    ac_power: payload.ac_power === undefined ? true : Boolean(payload.ac_power),
    max_class: payload.max_class || 'LaptopGpu',
    tok_per_sec: Number(payload.tok_per_sec ?? 45),
    active_model: payload.active_model || 'nessuno',
    eligible_models: Array.isArray(payload.eligible_models) ? [...payload.eligible_models] : [],
    hardware_fingerprint: payload.hardware_fingerprint || '',
    timestamp_secs: Number(payload.timestamp_secs ?? Math.floor(Date.now() / 1000)),
    nonce: Number(payload.nonce ?? 1),
    transport_mode: String(payload.transport_mode || 'direct-http').trim().toLowerCase(),
    relay_url: payload.relay_url || '',
    peer_id: payload.peer_id || '',
  };

  const message = canonicalHeartbeatMessage(finalPayload);
  const signature = await wallet.signMessage(message);

  return {
    payload: finalPayload,
    signature,
    signer: wallet.address,
  };
}

/**
 * Verifies an EIP-191 worker heartbeat signature and anti-replay timestamp skew window.
 */
export function verifySignedHeartbeat(
  payload,
  signature,
  { nowSecs = Math.floor(Date.now() / 1000), maxSkewSecs = DEFAULT_MAX_CLOCK_SKEW_SECS } = {}
) {
  if (!payload || typeof payload !== 'object' || !payload.worker) {
    return { valid: false, reason: 'Missing heartbeat payload or worker address' };
  }
  if (typeof signature !== 'string' || !signature.trim()) {
    return { valid: false, reason: 'Missing EIP-191 heartbeat signature' };
  }

  const ts = Number(payload.timestamp_secs);
  if (!Number.isFinite(ts) || Math.abs(Number(nowSecs) - ts) > Number(maxSkewSecs)) {
    return {
      valid: false,
      reason: `Heartbeat timestamp outside anti-replay skew window (±${maxSkewSecs}s)`,
    };
  }

  try {
    const message = canonicalHeartbeatMessage(payload);
    const recovered = verifyMessage(message, signature.trim());
    if (recovered.toLowerCase() !== String(payload.worker).trim().toLowerCase()) {
      return {
        valid: false,
        reason: 'EIP-191 signature signer does not match declared worker address',
        recovered,
      };
    }
    return { valid: true, signer: recovered };
  } catch {
    return { valid: false, reason: 'Malformed or invalid EIP-191 heartbeat signature' };
  }
}

/**
 * Multi-Worker P2P Pool supporting:
 * - EIP-191 signed heartbeats with anti-replay monotonic nonces
 * - Anti-Sybil hardware fingerprint deduplication & impossible telemetry quarantine
 * - Direct HTTP and Holepunch Blind Relay (`holepunch-relay`) NAT traversal abstraction
 * - Score-based model routing with automatic failover candidates & strict anti-downgrade 503
 * - Deterministic Anti-Downgrade Spot-Checks flagging `slash_candidate: true`
 */
export class P2PWorkerPool {
  constructor() {
    this.peers = new Map();
    this.fingerprintOwners = new Map();
  }

  registerHeartbeat(
    payload,
    signature = null,
    {
      requireSignature = true,
      nowSecs = Math.floor(Date.now() / 1000),
      maxSkewSecs = DEFAULT_MAX_CLOCK_SKEW_SECS,
    } = {}
  ) {
    if (!payload || typeof payload !== 'object' || !payload.worker) {
      return { ok: false, status: 400, reason: 'Invalid heartbeat payload: missing worker address' };
    }

    const key = String(payload.worker).trim().toLowerCase();
    let signatureVerified = false;

    if (requireSignature) {
      const check = verifySignedHeartbeat(payload, signature, { nowSecs, maxSkewSecs });
      if (!check.valid) {
        return { ok: false, status: 401, reason: check.reason };
      }
      signatureVerified = true;
    } else if (signature) {
      const check = verifySignedHeartbeat(payload, signature, { nowSecs, maxSkewSecs });
      signatureVerified = check.valid;
    }

    const existing = this.peers.get(key);
    const incomingNonce = Number(payload.nonce ?? 0);
    if (existing && Number.isFinite(incomingNonce) && incomingNonce <= existing.lastNonce) {
      return {
        ok: false,
        status: 409,
        reason: 'Replay detected: non-monotonic nonce',
      };
    }

    const rawTransport = String(payload.transport_mode || 'direct-http').trim().toLowerCase();
    const transportMode = rawTransport === 'holepunch-relay' ? 'holepunch-relay' : 'direct-http';

    const vramTotal = Number(payload.vram_total_mib ?? 0);
    const vramFree = Number(payload.vram_free_mib ?? 0);
    const tempC = Number(payload.temp_c ?? 0);
    const tokPerSec = Number(payload.tok_per_sec ?? 0);
    const acPower = payload.ac_power === undefined ? true : Boolean(payload.ac_power);
    const fingerprint = String(payload.hardware_fingerprint || '').trim();

    let quarantined = existing ? Boolean(existing.quarantined) : false;
    let slashCandidate = existing ? Boolean(existing.slash_candidate) : false;
    let quarantineReason = existing ? existing.quarantine_reason : '';

    // Anti-Sybil Check 1: Physically impossible hardware telemetry
    if (
      (vramTotal > 0 && vramFree > vramTotal) ||
      vramFree < 0 ||
      tokPerSec < 0 ||
      tokPerSec > MAX_CONSUMER_TOK_PER_SEC
    ) {
      quarantined = true;
      slashCandidate = true;
      quarantineReason = 'Anti-Sybil: impossible hardware telemetry (VRAM or tok/s out of physical bounds)';
    }

    // Anti-Sybil Check 2: Duplicate hardware fingerprint across distinct worker wallets
    if (fingerprint) {
      let owners = this.fingerprintOwners.get(fingerprint);
      if (!owners) {
        owners = new Set();
        this.fingerprintOwners.set(fingerprint, owners);
      }
      const otherOwners = [...owners].filter((ownerKey) => ownerKey !== key);
      owners.add(key);
      if (otherOwners.length > 0) {
        quarantined = true;
        slashCandidate = true;
        quarantineReason = 'Anti-Sybil: duplicate hardware_fingerprint across distinct worker wallets';
        for (const otherKey of otherOwners) {
          const otherPeer = this.peers.get(otherKey);
          if (otherPeer) {
            otherPeer.quarantined = true;
            otherPeer.slash_candidate = true;
            otherPeer.quarantine_reason = quarantineReason;
          }
        }
      }
    }

    const peer = {
      worker: String(payload.worker).trim(),
      endpoint: String(payload.endpoint || '').trim(),
      relay_url: String(payload.relay_url || '').trim(),
      peer_id: String(payload.peer_id || '').trim(),
      transport_mode: transportMode,
      gpu: String(payload.gpu || 'Unknown GPU').trim(),
      vram_total_mib: vramTotal,
      vram_free_mib: vramFree,
      temp_c: tempC,
      ac_power: acPower,
      max_class: String(payload.max_class || 'LaptopGpu').trim(),
      tok_per_sec: tokPerSec,
      active_model: String(payload.active_model || 'nessuno').trim(),
      eligible_models: Array.isArray(payload.eligible_models) ? [...payload.eligible_models].map(String) : [],
      hardware_fingerprint: fingerprint,
      lastNonce: incomingNonce,
      lastHeartbeatSecs: Number(payload.timestamp_secs || nowSecs),
      lastSeenSecs: Number(nowSecs),
      signature_verified: signatureVerified,
      quarantined,
      slash_candidate: slashCandidate,
      quarantine_reason: quarantineReason,
      spot_check_passed: existing ? Boolean(existing.spot_check_passed) : false,
      spot_check_score: existing ? Number(existing.spot_check_score) : 50,
      is_local: Boolean(payload.is_local),
    };

    this.peers.set(key, peer);

    return {
      ok: true,
      status: 200,
      peer: this._formatPeer(peer, nowSecs, DEFAULT_HEARTBEAT_TTL_SECS, 78),
    };
  }

  _formatPeer(peer, nowSecs, ttlSecs, maxTempC) {
    const ageSecs = Math.max(0, Number(nowSecs) - Number(peer.lastSeenSecs));
    const stale = ageSecs > ttlSecs;
    const overheated = peer.temp_c > maxTempC;
    const healthy = !stale && !overheated && !peer.quarantined && peer.ac_power !== false;

    return {
      worker: peer.worker,
      endpoint: peer.endpoint,
      relay_url: peer.relay_url,
      peer_id: peer.peer_id,
      transport_mode: peer.transport_mode,
      gpu: peer.gpu,
      vram_total_mib: peer.vram_total_mib,
      vram_free_mib: peer.vram_free_mib,
      temp_c: peer.temp_c,
      ac_power: peer.ac_power,
      max_class: peer.max_class,
      tok_per_sec: peer.tok_per_sec,
      active_model: peer.active_model,
      eligible_models: [...peer.eligible_models],
      hardware_fingerprint: peer.hardware_fingerprint,
      last_nonce: peer.lastNonce,
      last_seen_secs: peer.lastSeenSecs,
      age_secs: ageSecs,
      healthy,
      stale,
      overheated,
      quarantined: peer.quarantined,
      slash_candidate: peer.slash_candidate,
      quarantine_reason: peer.quarantine_reason,
      signature_verified: peer.signature_verified,
      spot_check_passed: peer.spot_check_passed,
      spot_check_score: peer.spot_check_score,
      is_local: peer.is_local,
    };
  }

  listPeers({
    nowSecs = Math.floor(Date.now() / 1000),
    ttlSecs = DEFAULT_HEARTBEAT_TTL_SECS,
    maxTempC = 78,
  } = {}) {
    const list = [];
    for (const peer of this.peers.values()) {
      list.push(this._formatPeer(peer, nowSecs, ttlSecs, maxTempC));
    }
    return list;
  }

  routeModel(
    modelId,
    {
      requiredVramMib = 0,
      maxTempC = 78,
      nowSecs = Math.floor(Date.now() / 1000),
      ttlSecs = DEFAULT_HEARTBEAT_TTL_SECS,
      excludeWorkers = [],
    } = {}
  ) {
    const excludeSet = new Set((excludeWorkers || []).map((w) => String(w).trim().toLowerCase()));
    const candidates = [];

    for (const [key, peer] of this.peers.entries()) {
      if (excludeSet.has(key)) continue;
      const ageSecs = Number(nowSecs) - Number(peer.lastSeenSecs);
      if (ageSecs > ttlSecs) continue;
      if (peer.quarantined) continue;
      if (peer.ac_power === false) continue;
      if (peer.temp_c > maxTempC) continue;
      if (!peer.eligible_models.includes(modelId)) continue;

      const effectiveVram =
        peer.vram_total_mib > 0
          ? Math.max(peer.vram_free_mib, peer.vram_total_mib - 1200)
          : peer.vram_free_mib;
      if (Number(requiredVramMib) > 0 && effectiveVram < Number(requiredVramMib)) continue;

      const score = peer.tok_per_sec - peer.temp_c * 0.2 + (peer.spot_check_passed ? 10 : 0);
      candidates.push({ peer, score });
    }

    if (candidates.length === 0) {
      return {
        routed: false,
        status: 503,
        model: modelId,
        reason: 'No healthy verified worker meets hardware/model requirements (downgrade prohibited)',
      };
    }

    candidates.sort((a, b) => b.score - a.score);
    const primary = candidates[0];

    return {
      routed: true,
      status: 200,
      model: modelId,
      worker: primary.peer.worker,
      endpoint: primary.peer.endpoint,
      transport_mode: primary.peer.transport_mode,
      relay_url: primary.peer.relay_url,
      peer_id: primary.peer.peer_id,
      gpu: primary.peer.gpu,
      temp_c: primary.peer.temp_c,
      signature_verified: primary.peer.signature_verified,
      score: Number(primary.score.toFixed(2)),
      failover_candidates: candidates.slice(1).map((c) => ({
        worker: c.peer.worker,
        endpoint: c.peer.endpoint,
        transport_mode: c.peer.transport_mode,
        relay_url: c.peer.relay_url,
        peer_id: c.peer.peer_id,
        gpu: c.peer.gpu,
        temp_c: c.peer.temp_c,
        score: Number(c.score.toFixed(2)),
      })),
    };
  }

  evaluateSpotCheck(
    workerAddr,
    {
      requestedModel = '',
      expectedClass = '',
      observedClass = '',
      observedLatencyMs = 0,
      maxExpectedLatencyMs = 5000,
      deterministicTokenMatch = true,
    } = {}
  ) {
    const key = String(workerAddr || '').trim().toLowerCase();
    const peer = this.peers.get(key);
    if (!peer) {
      return { ok: false, status: 404, reason: 'Worker peer not found in P2P pool' };
    }

    const reasons = [];
    if (expectedClass && observedClass && expectedClass !== observedClass) {
      reasons.push(`model class mismatch (expected=${expectedClass}, observed=${observedClass})`);
    }
    if (!deterministicTokenMatch) {
      reasons.push('deterministic probe token mismatch (possible silent model downgrade)');
    }
    const latency = Number(observedLatencyMs);
    if (!Number.isFinite(latency) || latency < 0 || latency > Number(maxExpectedLatencyMs)) {
      reasons.push(`anomalous spot-check latency (${observedLatencyMs}ms > ${maxExpectedLatencyMs}ms)`);
    }

    if (reasons.length > 0) {
      peer.quarantined = true;
      peer.slash_candidate = true;
      peer.spot_check_passed = false;
      peer.spot_check_score = 0;
      peer.quarantine_reason = `Spot-Check failed (${requestedModel || 'probe'}): ${reasons.join('; ')}`;

      return {
        ok: true,
        status: 200,
        passed: false,
        worker: peer.worker,
        requested_model: requestedModel,
        quarantined: true,
        slash_candidate: true,
        spot_check_score: 0,
        reason: peer.quarantine_reason,
      };
    }

    peer.spot_check_passed = true;
    peer.spot_check_score = 100;

    return {
      ok: true,
      status: 200,
      passed: true,
      worker: peer.worker,
      requested_model: requestedModel,
      quarantined: peer.quarantined,
      slash_candidate: peer.slash_candidate,
      spot_check_score: 100,
    };
  }
}
