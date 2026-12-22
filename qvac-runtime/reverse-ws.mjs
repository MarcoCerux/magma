/**
 * Magma Outbound-Only Reverse WebSocket Hub & One-Time Invite Registry (KZ-025)
 *
 * Pure Node.js (`node:crypto`, `node:events`) RFC 6455 WebSocket server + per-worker
 * cryptographic identity registry. Zero external npm dependencies (ideal for 0-GPU
 * Docker Trust Nodes).
 *
 * Security model:
 *  - Home/Gaming GPU Workers initiate outbound `wss://.../p2p/worker-stream` (zero
 *    open router ports, zero cloudflared, zero third-party GPU scavenging).
 *  - Operators issue single-use, time-bounded Invite Codes (`magma_inv_<hex>`).
 *    Only SHA-256 hashes are stored; raw invite codes are returned once at creation.
 *  - On first handshake, the worker signs an EIP-191 heartbeat payload with its local
 *    Tether WDK BIP-39 key. Redeeming an invite burns it permanently and binds the
 *    worker's public `0x...` address to the approved allowlist.
 *  - Operators can individually revoke any single `0x...` worker without rotating
 *    tokens for other workers.
 *  - 100% backwards-compatible with existing `MAGMA_WORKER_JOIN_TOKEN` workers.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import { timingSafeTokenEqual } from './config-loader.mjs';
import { verifySignedHeartbeat } from './p2p-mesh.mjs';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_FRAME_BYTES = 4 * 1024 * 1024; // 4 MiB anti-DoS cap

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ''), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/**
 * Minimal RFC 6455 server-side WebSocket wrapper over Node.js `net.Socket`.
 */
export class MinimalServerWebSocket extends EventEmitter {
  constructor(socket, initialHead) {
    super();
    this.socket = socket;
    this.readyState = 1; // OPEN
    this._buffer = initialHead && initialHead.length ? Buffer.from(initialHead) : Buffer.alloc(0);
    this._fragments = [];
    this._fragmentOpcode = 0;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose(1006, 'socket closed'));
    socket.on('error', (err) => {
      if (this.listenerCount('error') > 0) {
        this.emit('error', err);
      }
      this._handleClose(1006, err?.message || 'socket error');
    });

    if (this._buffer.length > 0) {
      queueMicrotask(() => this._drainFrames());
    }
  }

  sendText(text) {
    if (this.readyState !== 1 || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeWsFrame(0x1, Buffer.from(String(text), 'utf8')));
      return true;
    } catch {
      return false;
    }
  }

  sendJson(obj) {
    return this.sendText(JSON.stringify(obj));
  }

  ping(payload = '') {
    if (this.readyState !== 1 || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeWsFrame(0x9, Buffer.from(String(payload), 'utf8')));
      return true;
    } catch {
      return false;
    }
  }

  pong(payloadBuf) {
    if (this.readyState !== 1 || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeWsFrame(0xa, payloadBuf || Buffer.alloc(0)));
      return true;
    } catch {
      return false;
    }
  }

  close(code = 1000, reason = '') {
    if (this.readyState !== 1) return;
    this.readyState = 2; // CLOSING
    try {
      const reasonBuf = Buffer.from(String(reason || '').slice(0, 120), 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      if (!this.socket.destroyed) {
        this.socket.write(encodeWsFrame(0x8, payload));
        this.socket.end();
      }
    } catch {}
    this._handleClose(code, reason);
  }

  _handleClose(code, reason) {
    if (this.readyState === 3) return;
    this.readyState = 3; // CLOSED
    this.emit('close', code, reason);
  }

  _onData(chunk) {
    if (this.readyState !== 1) return;
    this._buffer = this._buffer.length ? Buffer.concat([this._buffer, chunk]) : Buffer.from(chunk);
    if (this._buffer.length > MAX_WS_FRAME_BYTES + 1024) {
      this.close(1009, 'Message too large');
      return;
    }
    this._drainFrames();
  }

  _drainFrames() {
    while (this.readyState === 1 && this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
          this.close(1009, 'Frame exceeds max size');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_FRAME_BYTES) {
        this.close(1009, 'Frame exceeds max size');
        return;
      }

      const maskBytes = masked ? 4 : 0;
      const totalLen = offset + maskBytes + payloadLen;
      if (this._buffer.length < totalLen) return;

      let payload = Buffer.from(this._buffer.subarray(offset + maskBytes, totalLen));
      if (masked) {
        const mask = this._buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i += 1) {
          payload[i] ^= mask[i & 3];
        }
      }
      this._buffer = this._buffer.subarray(totalLen);

      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        this.close(code, reason);
        return;
      }
      if (opcode === 0x9) {
        this.pong(payload);
        continue;
      }
      if (opcode === 0xa) {
        this.emit('pong', payload);
        continue;
      }

      if (opcode === 0x0) {
        if (this._fragmentOpcode === 0) continue;
        this._fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragments);
          const op = this._fragmentOpcode;
          this._fragments = [];
          this._fragmentOpcode = 0;
          if (op === 0x1) this.emit('message', full.toString('utf8'));
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          if (opcode === 0x1) this.emit('message', payload.toString('utf8'));
        } else {
          this._fragmentOpcode = opcode;
          this._fragments = [payload];
        }
      }
    }
  }
}

export function acceptWebSocketUpgrade(req, socket, head) {
  const key = String(req.headers['sec-websocket-key'] || '').trim();
  const upgrade = String(req.headers.upgrade || '').trim().toLowerCase();
  if (!key || upgrade !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return null;
  }
  const acceptKey = crypto
    .createHash('sha1')
    .update(key + WS_MAGIC_GUID, 'utf8')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey}\r\n` +
      '\r\n'
  );
  return new MinimalServerWebSocket(socket, head);
}

/**
 * Per-Worker One-Time Invite Code & Approved Public-Key Registry.
 * Stores only SHA-256 hashes of invite codes (zero plaintext secrets on disk).
 */
export class WorkerInviteRegistry {
  constructor({ persistPath = '', autoApprove = false, pendingTtlSecs = 3600 } = {}) {
    this.persistPath = persistPath ? path.resolve(persistPath) : '';
    this.autoApprove = Boolean(autoApprove);
    this.pendingTtlSecs = Math.max(300, Math.min(86400, Math.floor(Number(pendingTtlSecs || 3600))));
    this.invites = new Map(); // codeHash -> { id, codeHash, label, createdAtSecs, expiresAtSecs, usedBy, usedAtSecs, revoked }
    this.approvedWorkers = new Map(); // addrLower -> { worker, label, approvedAtSecs, inviteId, revoked, revokedAtSecs }
    this.pendingWorkers = new Map(); // addrLower -> { worker, pairingCode, gpu, vramTotalMib, vramFreeMib, tempC, eligibleModels, peerIp, requestedAtSecs, expiresAtSecs }
    this._load();
  }

  _load() {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (Array.isArray(raw.invites)) {
        for (const item of raw.invites) {
          if (item && item.codeHash) this.invites.set(item.codeHash, item);
        }
      }
      if (Array.isArray(raw.approvedWorkers)) {
        for (const w of raw.approvedWorkers) {
          if (w && w.worker) this.approvedWorkers.set(String(w.worker).toLowerCase(), w);
        }
      }
    } catch {}
  }

  _save() {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const data = {
        schema: 'magma-worker-registry/v1',
        updatedAtSecs: Math.floor(Date.now() / 1000),
        invites: [...this.invites.values()],
        approvedWorkers: [...this.approvedWorkers.values()],
      };
      fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    } catch {}
  }

  createInvite({ label = 'Founding GPU Worker', ttlSecs = 900 } = {}) {
    const nowSecs = Math.floor(Date.now() / 1000);
    const boundedTtl = Math.max(60, Math.min(86400, Math.floor(Number(ttlSecs || 900))));
    const rawCode = `magma_inv_${crypto.randomBytes(18).toString('hex')}`;
    const codeHash = sha256Hex(rawCode);
    const id = `inv_${codeHash.slice(0, 10)}`;
    const record = {
      id,
      codeHash,
      label: String(label || 'Founding GPU Worker').slice(0, 80),
      createdAtSecs: nowSecs,
      expiresAtSecs: nowSecs + boundedTtl,
      usedBy: '',
      usedAtSecs: 0,
      revoked: false,
    };
    this.invites.set(codeHash, record);
    this._save();
    return {
      ok: true,
      id,
      invite_code: rawCode,
      label: record.label,
      expires_at_secs: record.expiresAtSecs,
      ttl_secs: boundedTtl,
    };
  }

  redeemInvite(rawCode, workerAddress) {
    const code = String(rawCode || '').trim();
    const worker = String(workerAddress || '').trim();
    if (!code || !/^0x[0-9a-fA-F]{40}$/.test(worker)) {
      return { ok: false, status: 401, error: 'Invalid invite code or worker address.' };
    }
    const nowSecs = Math.floor(Date.now() / 1000);
    const targetHash = sha256Hex(code);
    let matched = null;
    for (const [hash, rec] of this.invites.entries()) {
      if (timingSafeTokenEqual(hash, targetHash)) {
        matched = rec;
        break;
      }
    }
    if (!matched) {
      return { ok: false, status: 401, error: 'Unknown worker invite code.' };
    }
    if (matched.revoked) {
      return { ok: false, status: 401, error: 'Invite code has been revoked.' };
    }
    if (matched.usedBy) {
      return { ok: false, status: 401, error: 'Invite code was already redeemed (single-use).' };
    }
    if (nowSecs > matched.expiresAtSecs) {
      return { ok: false, status: 401, error: 'Invite code has expired.' };
    }

    const addrKey = worker.toLowerCase();
    matched.usedBy = worker;
    matched.usedAtSecs = nowSecs;
    this.approvedWorkers.set(addrKey, {
      worker,
      label: matched.label,
      approvedAtSecs: nowSecs,
      inviteId: matched.id,
      revoked: false,
      revokedAtSecs: 0,
    });
    this._save();
    return { ok: true, worker, inviteId: matched.id, label: matched.label };
  }

  isWorkerApproved(workerAddress) {
    const addrKey = String(workerAddress || '').trim().toLowerCase();
    if (!addrKey) return false;
    const rec = this.approvedWorkers.get(addrKey);
    return Boolean(rec && !rec.revoked);
  }

  isWorkerRevoked(workerAddress) {
    const addrKey = String(workerAddress || '').trim().toLowerCase();
    if (!addrKey) return false;
    const rec = this.approvedWorkers.get(addrKey);
    return Boolean(rec && rec.revoked);
  }

  revokeWorker(workerAddress) {
    const worker = String(workerAddress || '').trim();
    const addrKey = worker.toLowerCase();
    if (!/^0x[0-9a-fA-F]{40}$/.test(worker)) {
      return { ok: false, status: 400, error: 'Invalid 0x worker address.' };
    }
    const nowSecs = Math.floor(Date.now() / 1000);
    const existing = this.approvedWorkers.get(addrKey) || {
      worker,
      label: 'Revoked Worker',
      approvedAtSecs: 0,
      inviteId: '',
    };
    existing.revoked = true;
    existing.revokedAtSecs = nowSecs;
    this.approvedWorkers.set(addrKey, existing);
    this._save();
    return { ok: true, worker, revoked: true, revoked_at_secs: nowSecs };
  }

  pruneExpiredPending(nowSecs = Math.floor(Date.now() / 1000)) {
    for (const [k, item] of this.pendingWorkers.entries()) {
      if (nowSecs > item.expiresAtSecs) {
        this.pendingWorkers.delete(k);
      }
    }
  }

  enqueuePendingWorker(hbPayload, peerIp = '') {
    const worker = String(hbPayload?.worker || '').trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(worker)) {
      return { ok: false, status: 400, error: 'Invalid 0x worker address.' };
    }
    const nowSecs = Math.floor(Date.now() / 1000);
    this.pruneExpiredPending(nowSecs);
    const addrKey = worker.toLowerCase();

    // Anti-spam cap: max 5 simultaneous pending requests per IP
    const normIp = String(peerIp || '').trim();
    if (normIp && !this.pendingWorkers.has(addrKey)) {
      let sameIpCount = 0;
      for (const p of this.pendingWorkers.values()) {
        if (p.peerIp === normIp) sameIpCount += 1;
      }
      if (sameIpCount >= 5) {
        return { ok: false, status: 429, error: 'Too many pending pairing requests from this IP (max 5/hour).' };
      }
    }

    const existing = this.pendingWorkers.get(addrKey);
    const pairingCode = existing
      ? existing.pairingCode
      : `MAGMA-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const entry = {
      worker,
      pairingCode,
      gpu: String(hbPayload.gpu || 'NVIDIA GPU').slice(0, 80),
      vramTotalMib: Math.max(0, Number(hbPayload.vram_total_mib || 0)),
      vramFreeMib: Math.max(0, Number(hbPayload.vram_free_mib || 0)),
      tempC: Math.max(0, Number(hbPayload.temp_c || 0)),
      eligibleModels: Array.isArray(hbPayload.eligible_models) ? hbPayload.eligible_models.slice(0, 16).map(String) : [],
      peerIp: normIp,
      requestedAtSecs: existing ? existing.requestedAtSecs : nowSecs,
      expiresAtSecs: existing ? existing.expiresAtSecs : nowSecs + this.pendingTtlSecs,
    };
    this.pendingWorkers.set(addrKey, entry);
    return { ok: true, entry };
  }

  approveWorker({ worker = '', pairingCode = '', label = '' } = {}) {
    const nowSecs = Math.floor(Date.now() / 1000);
    this.pruneExpiredPending(nowSecs);

    let targetAddr = String(worker || '').trim();
    const normCode = String(pairingCode || '').trim().toUpperCase();
    let pendingEntry = null;

    if (targetAddr && /^0x[0-9a-fA-F]{40}$/.test(targetAddr)) {
      pendingEntry = this.pendingWorkers.get(targetAddr.toLowerCase()) || null;
    } else if (normCode) {
      for (const entry of this.pendingWorkers.values()) {
        if (entry.pairingCode === normCode) {
          pendingEntry = entry;
          targetAddr = entry.worker;
          break;
        }
      }
    }

    if (!/^0x[0-9a-fA-F]{40}$/.test(targetAddr)) {
      return { ok: false, status: 404, error: 'Pending worker or valid 0x address not found (may have expired).' };
    }

    const addrKey = targetAddr.toLowerCase();
    this.pendingWorkers.delete(addrKey);
    const finalLabel =
      String(label || '').trim() ||
      (pendingEntry ? `${pendingEntry.gpu} (${pendingEntry.pairingCode})` : 'Approved GPU Worker');
    this.approvedWorkers.set(addrKey, {
      worker: targetAddr,
      label: finalLabel.slice(0, 80),
      approvedAtSecs: nowSecs,
      inviteId: pendingEntry ? pendingEntry.pairingCode : 'operator-direct',
      revoked: false,
      revokedAtSecs: 0,
    });
    this._save();
    return { ok: true, worker: targetAddr, label: finalLabel, approved_at_secs: nowSecs };
  }

  rejectPendingWorker({ worker = '', pairingCode = '' } = {}) {
    this.pruneExpiredPending();
    let addrKey = String(worker || '').trim().toLowerCase();
    const normCode = String(pairingCode || '').trim().toUpperCase();
    if (!addrKey && normCode) {
      for (const [k, entry] of this.pendingWorkers.entries()) {
        if (entry.pairingCode === normCode) {
          addrKey = k;
          break;
        }
      }
    }
    const existing = this.pendingWorkers.get(addrKey);
    if (!existing) {
      return { ok: false, status: 404, error: 'Pending worker request not found.' };
    }
    this.pendingWorkers.delete(addrKey);
    return { ok: true, worker: existing.worker, rejected: true };
  }

  listSummary() {
    const nowSecs = Math.floor(Date.now() / 1000);
    this.pruneExpiredPending(nowSecs);
    const invites = [...this.invites.values()].map((i) => ({
      id: i.id,
      label: i.label,
      created_at_secs: i.createdAtSecs,
      expires_at_secs: i.expiresAtSecs,
      status: i.revoked
        ? 'revoked'
        : i.usedBy
          ? 'redeemed'
          : nowSecs > i.expiresAtSecs
            ? 'expired'
            : 'active',
      used_by: i.usedBy || null,
    }));
    const workers = [...this.approvedWorkers.values()].map((w) => ({
      worker: w.worker,
      label: w.label,
      approved_at_secs: w.approvedAtSecs,
      invite_id: w.inviteId || null,
      revoked: Boolean(w.revoked),
    }));
    const pending = [...this.pendingWorkers.values()].map((p) => ({
      worker: p.worker,
      pairing_code: p.pairingCode,
      gpu: p.gpu,
      vram_total_mib: p.vramTotalMib,
      vram_free_mib: p.vramFreeMib,
      temp_c: p.tempC,
      eligible_models: p.eligibleModels,
      requested_at_secs: p.requestedAtSecs,
      expires_at_secs: p.expiresAtSecs,
      remaining_secs: Math.max(0, p.expiresAtSecs - nowSecs),
    }));
    return { auto_approve: this.autoApprove, invites, workers, pending };
  }
}

/**
 * Hub managing outbound-only reverse WebSocket connections from home/gaming GPU workers.
 */
export class ReverseWorkerHub {
  constructor({ p2pPool, inviteRegistry, stipendLedger = null, sharedJoinToken = '', pingIntervalMs = 25000 } = {}) {
    this.p2pPool = p2pPool;
    this.inviteRegistry = inviteRegistry;
    this.stipendLedger = stipendLedger;
    this.sharedJoinToken = String(sharedJoinToken || '').trim();
    this.sessions = new Map(); // workerLower -> { ws, worker, peerIp, connectedAtSecs }
    this.pendingSessions = new Map(); // workerLower -> { ws, worker, peerIp, lastHbPayload, lastSignature, authTimeout }
    this.pendingJobs = new Map(); // requestId -> { workerLower, resolve, reject, onMeta, onDelta, stats, timer }
    this._pingTimer = setInterval(() => {
      for (const session of this.sessions.values()) {
        session.ws.ping('magma-hb');
      }
      for (const ps of this.pendingSessions.values()) {
        ps.ws.ping('magma-pending');
      }
    }, Math.max(5000, Number(pingIntervalMs || 25000)));
    if (typeof this._pingTimer.unref === 'function') this._pingTimer.unref();
  }

  hasConnectedWorker(workerAddress) {
    const key = String(workerAddress || '').trim().toLowerCase();
    const s = this.sessions.get(key);
    return Boolean(s && s.ws && s.ws.readyState === 1);
  }

  disconnectWorker(workerAddress, reason = 'Worker revoked by operator') {
    const key = String(workerAddress || '').trim().toLowerCase();
    const pending = this.pendingSessions.get(key);
    if (pending) {
      this.pendingSessions.delete(key);
      try {
        pending.ws.sendJson({ type: 'auth_error', status: 403, error: reason });
        pending.ws.close(4003, reason);
      } catch {}
    }
    const session = this.sessions.get(key);
    if (session) {
      this.sessions.delete(key);
      try {
        session.ws.sendJson({ type: 'revoked', error: reason });
        session.ws.close(4003, reason);
      } catch {}
    }
    this._failJobsForWorker(key, reason);
    this._markWorkerOfflineInPool(key);
  }

  /**
   * Instantly promotes a live waiting pending reverse-ws worker to active authenticated status
   * right when the Operator clicks Approve (zero restart needed on the gamer's PC!).
   */
  promotePendingWorker(workerAddress) {
    const key = String(workerAddress || '').trim().toLowerCase();
    const pending = this.pendingSessions.get(key);
    if (!pending || !pending.ws || pending.ws.readyState !== 1) {
      return false;
    }
    this.pendingSessions.delete(key);
    if (pending.promoteFn) {
      return pending.promoteFn();
    }
    return false;
  }

  _markWorkerOfflineInPool(workerLower) {
    if (!this.p2pPool || !this.p2pPool.peers) return;
    const peer = this.p2pPool.peers.get(workerLower);
    if (peer) {
      peer.lastSeenSecs = 0;
      peer.active_jobs = 0;
    }
  }

  _failJobsForWorker(workerLower, reason) {
    for (const [reqId, job] of this.pendingJobs.entries()) {
      if (job.workerLower === workerLower) {
        clearTimeout(job.timer);
        this.pendingJobs.delete(reqId);
        const err = new Error(reason || 'Reverse worker disconnected');
        err.httpStatus = 503;
        job.reject(err);
      }
    }
  }

  handleUpgrade(req, socket, head, peerIp) {
    const ws = acceptWebSocketUpgrade(req, socket, head);
    if (!ws) return;
    ws.on('error', () => {});

    let authedWorkerLower = '';
    let pendingWorkerLower = '';
    let pendingTimer = null;
    const authTimeout = setTimeout(() => {
      if (!authedWorkerLower && !pendingWorkerLower) {
        ws.sendJson({ type: 'auth_error', status: 401, error: 'Authentication timeout (send EIP-191 auth frame within 10s).' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10000);

    const completeAuth = (hbPayload, signature, workerAddr, workerLower, extraFlags = {}) => {
      hbPayload.transport_mode = 'reverse-ws';
      hbPayload.endpoint = `reverse-ws://${workerAddr}`;
      hbPayload.peer_ip = peerIp || hbPayload.peer_ip || '';
      const reg = this.p2pPool.registerHeartbeat(hbPayload, signature, { requireSignature: true });
      if (!reg.ok) {
        ws.sendJson({ type: 'auth_error', status: reg.status || 401, error: reg.reason || 'Invalid EIP-191 signature' });
        ws.close(4001, reg.reason || 'Invalid signature');
        return false;
      }

      clearTimeout(authTimeout);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      if (pendingWorkerLower) {
        this.pendingSessions.delete(pendingWorkerLower);
        pendingWorkerLower = '';
      }
      const prev = this.sessions.get(workerLower);
      if (prev && prev.ws !== ws) {
        try {
          prev.ws.close(4000, 'Replaced by newer connection');
        } catch {}
      }
      authedWorkerLower = workerLower;
      this.sessions.set(workerLower, {
        ws,
        worker: workerAddr,
        peerIp: peerIp || '',
        connectedAtSecs: Math.floor(Date.now() / 1000),
      });
      ws.sendJson({
        type: 'auth_ok',
        worker: workerAddr,
        transport_mode: 'reverse-ws',
        approved: true,
        stipend: this.stipendLedger
          ? this.stipendLedger.getWorkerSummary(workerAddr, {
              gpu: hbPayload.gpu,
              vramTotalMib: hbPayload.vram_total_mib,
              transportMode: 'reverse-ws',
            })
          : null,
        ...extraFlags,
      });
      return true;
    };

    ws.on('message', (rawText) => {
      let msg;
      try {
        msg = JSON.parse(rawText);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'auth' || msg.type === 'heartbeat') {
        const hbPayload = msg.payload && typeof msg.payload === 'object' ? { ...msg.payload } : null;
        const signature = String(msg.signature || '').trim();
        if (!hbPayload || !hbPayload.worker || !signature) {
          ws.sendJson({ type: 'auth_error', status: 400, error: 'Signed EIP-191 heartbeat payload is required.' });
          return;
        }
        const workerAddr = String(hbPayload.worker).trim();
        const workerLower = workerAddr.toLowerCase();

        if (this.inviteRegistry && this.inviteRegistry.isWorkerRevoked(workerAddr)) {
          ws.sendJson({ type: 'auth_error', status: 403, error: 'Worker address has been revoked by operator.' });
          ws.close(4003, 'Worker revoked');
          return;
        }

        if (!authedWorkerLower) {
          const providedToken = String(msg.worker_token || '').trim();
          const providedInvite = String(msg.invite_code || '').trim();
          const tokenOk = Boolean(this.sharedJoinToken && providedToken && timingSafeTokenEqual(providedToken, this.sharedJoinToken));
          const alreadyApproved = Boolean(this.inviteRegistry && this.inviteRegistry.isWorkerApproved(workerAddr));
          let inviteRedeemed = false;

          if (!tokenOk && !alreadyApproved) {
            if (providedInvite && this.inviteRegistry) {
              const res = this.inviteRegistry.redeemInvite(providedInvite, workerAddr);
              if (!res.ok) {
                ws.sendJson({ type: 'auth_error', status: res.status || 401, error: res.error });
                ws.close(4001, res.error);
                return;
              }
              inviteRedeemed = true;
            } else if (this.inviteRegistry) {
              // Validate EIP-191 signature BEFORE enqueuing into pending pairing queue (anti-spoof)
              hbPayload.transport_mode = 'reverse-ws';
              hbPayload.endpoint = `reverse-ws://${workerAddr}`;
              const sigCheck = verifySignedHeartbeat(hbPayload, signature);
              if (!sigCheck.valid) {
                ws.sendJson({ type: 'auth_error', status: 401, error: sigCheck.reason || 'Invalid EIP-191 signature' });
                ws.close(4001, 'Invalid signature');
                return;
              }

              // Modalita B: Auto-Approve if enabled and GPU meets >= 3 GB VRAM + eligible models
              const hasRealGpu =
                Number(hbPayload.vram_total_mib || 0) >= 3000 &&
                Array.isArray(hbPayload.eligible_models) &&
                hbPayload.eligible_models.length > 0;
              if (this.inviteRegistry.autoApprove && hasRealGpu) {
                this.inviteRegistry.approveWorker({ worker: workerAddr, label: `${hbPayload.gpu || 'GPU'} (Auto-Approved)` });
                completeAuth(hbPayload, signature, workerAddr, workerLower, { invite_redeemed: false, auto_approved: true });
                return;
              }

              // Modalita A (Default): 1-Hour Self-Service Device Pairing Queue (1-click Operator Approve)
              const enq = this.inviteRegistry.enqueuePendingWorker(hbPayload, peerIp);
              if (!enq.ok) {
                ws.sendJson({ type: 'auth_error', status: enq.status || 429, error: enq.error });
                ws.close(4001, enq.error);
                return;
              }
              clearTimeout(authTimeout);
              pendingWorkerLower = workerLower;
              const entry = enq.entry;
              const remainMs = Math.max(5000, (entry.expiresAtSecs - Math.floor(Date.now() / 1000)) * 1000);
              if (pendingTimer) clearTimeout(pendingTimer);
              pendingTimer = setTimeout(() => {
                if (pendingWorkerLower && !authedWorkerLower) {
                  this.pendingSessions.delete(pendingWorkerLower);
                  ws.sendJson({ type: 'auth_error', status: 401, error: 'Pairing request expired (1h TTL). Click Save & Connect to retry.' });
                  ws.close(4001, 'Pairing expired');
                }
              }, remainMs);

              this.pendingSessions.set(workerLower, {
                ws,
                worker: workerAddr,
                peerIp: peerIp || '',
                promoteFn: () => {
                  // EIP-191 signature was already cryptographically verified on entry.
                  // Promote live socket immediately; worker sends a fresh signed heartbeat upon auth_ok.
                  clearTimeout(authTimeout);
                  if (pendingTimer) {
                    clearTimeout(pendingTimer);
                    pendingTimer = null;
                  }
                  if (pendingWorkerLower) {
                    this.pendingSessions.delete(pendingWorkerLower);
                    pendingWorkerLower = '';
                  }
                  const prev = this.sessions.get(workerLower);
                  if (prev && prev.ws !== ws) {
                    try {
                      prev.ws.close(4000, 'Replaced by newer connection');
                    } catch {}
                  }
                  authedWorkerLower = workerLower;
                  this.sessions.set(workerLower, {
                    ws,
                    worker: workerAddr,
                    peerIp: peerIp || '',
                    connectedAtSecs: Math.floor(Date.now() / 1000),
                  });
                  // Also register initial peer snapshot if original timestamp is still fresh
                  this.p2pPool.registerHeartbeat(
                    { ...hbPayload, peer_ip: peerIp || hbPayload.peer_ip || '' },
                    signature,
                    { requireSignature: true }
                  );
                  ws.sendJson({
                    type: 'auth_ok',
                    worker: workerAddr,
                    transport_mode: 'reverse-ws',
                    approved: true,
                    invite_redeemed: false,
                    operator_approved: true,
                    pairing_code: entry.pairingCode,
                    stipend: this.stipendLedger
                      ? this.stipendLedger.getWorkerSummary(workerAddr, {
                          gpu: hbPayload.gpu,
                          vramTotalMib: hbPayload.vram_total_mib,
                          transportMode: 'reverse-ws',
                        })
                      : null,
                  });
                  return true;
                },
              });

              ws.sendJson({
                type: 'auth_pending',
                worker: workerAddr,
                pairing_code: entry.pairingCode,
                expires_at_secs: entry.expiresAtSecs,
                message: `Pending Operator approval (${entry.pairingCode}, valid 1h).`,
              });
              return;
            }
          }

          completeAuth(hbPayload, signature, workerAddr, workerLower, { invite_redeemed: inviteRedeemed });
          return;
        }

        // Subsequent heartbeats on already authenticated reverse socket
        if (workerLower !== authedWorkerLower) {
          ws.sendJson({ type: 'error', error: 'Worker address mismatch on authenticated reverse stream.' });
          return;
        }
        hbPayload.transport_mode = 'reverse-ws';
        hbPayload.endpoint = `reverse-ws://${workerAddr}`;
        hbPayload.peer_ip = peerIp || hbPayload.peer_ip || '';
        const reg = this.p2pPool.registerHeartbeat(hbPayload, signature, { requireSignature: true });
        ws.sendJson({
          type: 'heartbeat_ack',
          ok: Boolean(reg.ok),
          status: reg.status || 200,
          stipend: this.stipendLedger
            ? this.stipendLedger.getWorkerSummary(workerAddr, {
                gpu: hbPayload.gpu,
                vramTotalMib: hbPayload.vram_total_mib,
                transportMode: 'reverse-ws',
              })
            : null,
        });
        return;
      }

      if (!authedWorkerLower) return;

      if (msg.type === 'offline') {
        this._markWorkerOfflineInPool(authedWorkerLower);
        this._failJobsForWorker(authedWorkerLower, 'Worker went offline/paused cleanly');
        ws.sendJson({ type: 'offline_ack', ok: true });
        return;
      }

      if (msg.type === 'infer_event' && msg.request_id) {
        const job = this.pendingJobs.get(String(msg.request_id));
        if (!job || job.workerLower !== authedWorkerLower) return;
        const ev = msg.event || {};
        if (ev.type === 'meta') {
          if (ev.gpu) job.stats.gpu = ev.gpu;
          if (Number.isFinite(Number(ev.tempC ?? ev.temp_c))) job.stats.tempC = Number(ev.tempC ?? ev.temp_c);
          if (typeof job.onMeta === 'function') job.onMeta(ev);
        } else if (ev.type === 'delta' || ev.type === 'content') {
          const chunk = String(ev.content ?? ev.text ?? '');
          if (chunk) {
            job.stats.fullText += chunk;
            if (typeof job.onDelta === 'function') job.onDelta(chunk);
          }
        } else if (ev.type === 'done') {
          clearTimeout(job.timer);
          this.pendingJobs.delete(String(msg.request_id));
          if (Number.isFinite(Number(ev.promptTokens ?? ev.prompt_tokens))) {
            job.stats.promptTokens = Number(ev.promptTokens ?? ev.prompt_tokens);
          }
          if (Number.isFinite(Number(ev.completionTokens ?? ev.completion_tokens))) {
            job.stats.completionTokens = Number(ev.completionTokens ?? ev.completion_tokens);
          }
          if (Number.isFinite(Number(ev.tokPerSec ?? ev.tok_per_sec))) {
            job.stats.tokPerSec = Number(ev.tokPerSec ?? ev.tok_per_sec);
          }
          if (ev.gpu) job.stats.gpu = ev.gpu;
          if (Number.isFinite(Number(ev.tempC ?? ev.temp_c))) job.stats.tempC = Number(ev.tempC ?? ev.temp_c);
          job.resolve(job.stats);
        } else if (ev.type === 'error') {
          clearTimeout(job.timer);
          this.pendingJobs.delete(String(msg.request_id));
          const err = new Error(String(ev.error || 'Reverse worker inference error'));
          err.httpStatus = Number.isInteger(ev.httpStatus) ? ev.httpStatus : 503;
          job.reject(err);
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (pendingTimer) clearTimeout(pendingTimer);
      if (pendingWorkerLower) {
        const curP = this.pendingSessions.get(pendingWorkerLower);
        if (curP && curP.ws === ws) this.pendingSessions.delete(pendingWorkerLower);
      }
      if (authedWorkerLower) {
        const current = this.sessions.get(authedWorkerLower);
        if (current && current.ws === ws) {
          this.sessions.delete(authedWorkerLower);
          this._markWorkerOfflineInPool(authedWorkerLower);
          this._failJobsForWorker(authedWorkerLower, 'Reverse worker stream closed');
        }
      }
    });
  }

  dispatchInfer({ peer, modelId, system, prompt, maxTokens, onMeta, onDelta, timeoutMs = 180000 }) {
    const workerLower = String(peer?.worker || '').trim().toLowerCase();
    const session = this.sessions.get(workerLower);
    if (!session || !session.ws || session.ws.readyState !== 1) {
      const err = new Error('Reverse GPU worker is not currently connected.');
      err.httpStatus = 503;
      return Promise.reject(err);
    }

    const requestId = `req_${crypto.randomBytes(10).toString('hex')}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingJobs.delete(requestId);
        const err = new Error('Reverse worker inference timeout.');
        err.httpStatus = 504;
        reject(err);
      }, timeoutMs);

      this.pendingJobs.set(requestId, {
        workerLower,
        resolve,
        reject,
        onMeta,
        onDelta,
        timer,
        stats: {
          fullText: '',
          promptTokens: 0,
          completionTokens: 0,
          tokPerSec: Number(peer.tok_per_sec || 0),
          gpu: peer.gpu || 'Remote GPU',
          tempC: Number(peer.temp_c || 0),
        },
      });

      const ok = session.ws.sendJson({
        type: 'infer_request',
        request_id: requestId,
        model_id: modelId,
        system,
        prompt,
        max_tokens: maxTokens,
      });
      if (!ok) {
        clearTimeout(timer);
        this.pendingJobs.delete(requestId);
        const err = new Error('Failed to write inference request to reverse worker socket.');
        err.httpStatus = 503;
        reject(err);
      }
    });
  }

  close() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    for (const session of this.sessions.values()) {
      try {
        session.ws.close(1001, 'Trust Node shutting down');
      } catch {}
    }
    for (const ps of this.pendingSessions.values()) {
      try {
        ps.ws.close(1001, 'Trust Node shutting down');
      } catch {}
    }
    this.pendingSessions.clear();
    this.sessions.clear();
  }
}
