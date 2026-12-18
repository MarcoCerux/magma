/**
 * End-to-End & Security Verification Suite for KZ-025 (NAT-Zero Reverse-WS,
 * One-Time EIP-191 Invite Codes, Individual Worker Revocation & Gaming Auto-Pause).
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Wallet } from 'ethers';

import { checkPublicDemoAccess } from './config-loader.mjs';
import { P2PWorkerPool, canonicalHeartbeatMessage } from './p2p-mesh.mjs';
import { ReverseWorkerHub, WorkerInviteRegistry } from './reverse-ws.mjs';
import { buildReverseWsUrl, evaluateGamingAutoPause } from './magma-qvac-worker.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'magma-kz025-'));
const registryPath = path.join(tmpDir, 'registry.json');

async function signHb(wallet, payload) {
  const finalPayload = {
    ...payload,
    worker: wallet.address,
    transport_mode: 'reverse-ws',
  };
  const signature = await wallet.signMessage(canonicalHeartbeatMessage(finalPayload));
  return { payload: finalPayload, signature };
}

function waitForWsMessage(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
    const onMsg = (ev) => {
      let data;
      try {
        data = JSON.parse(String(ev.data || ''));
      } catch {
        return;
      }
      if (!predicate || predicate(data)) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMsg);
        resolve(data);
      }
    };
    ws.addEventListener('message', onMsg);
  });
}

async function run() {
  // 1) Public Demo Guard fail-closed on new Operator invite/revoke routes
  const adminTok = 'admin-secret-kz025-xyz';
  for (const [m, p] of [
    ['GET', '/operator/invites'],
    ['POST', '/operator/invites'],
    ['POST', '/operator/settings'],
    ['POST', '/operator/workers/approve'],
    ['POST', '/operator/workers/reject'],
    ['POST', '/operator/workers/revoke'],
  ]) {
    const blocked = checkPublicDemoAccess({ method: m, pathname: p, publicDemoMode: true, adminToken: adminTok });
    assert.equal(blocked.allowed, false, `${m} ${p} must be blocked without admin Bearer`);
    assert.equal(blocked.status, 403);
    const allowed = checkPublicDemoAccess({
      method: m,
      pathname: p,
      authHeader: `Bearer ${adminTok}`,
      publicDemoMode: true,
      adminToken: adminTok,
    });
    assert.equal(allowed.allowed, true, `${m} ${p} must allow valid admin Bearer`);
  }

  // 2) Gaming Auto-Pause state machine
  const g1 = evaluateGamingAutoPause({ enabled: true, activeJobs: 0, utilizationPct: 48, wasGamingPaused: false, nowMs: 1000 });
  assert.equal(g1.gamingPaused, true, 'Idle + 48% GPU util must trigger Gaming Auto-Pause');
  const g2 = evaluateGamingAutoPause({ enabled: true, activeJobs: 1, utilizationPct: 95, wasGamingPaused: false, nowMs: 2000 });
  assert.equal(g2.gamingPaused, false, 'Active Magma job must NOT self-trigger Gaming Auto-Pause');
  const g3 = evaluateGamingAutoPause({ enabled: true, activeJobs: 0, utilizationPct: 8, wasGamingPaused: true, lowUtilSinceMs: 10000, nowMs: 25000 });
  assert.equal(g3.gamingPaused, true, 'Must stay paused during 30s cooldown');
  const g4 = evaluateGamingAutoPause({ enabled: true, activeJobs: 0, utilizationPct: 8, wasGamingPaused: true, lowUtilSinceMs: 10000, nowMs: 41000 });
  assert.equal(g4.gamingPaused, false, 'Must auto-resume after 30s below 20% util');
  assert.equal(buildReverseWsUrl('https://eu.magmafoundry.org/'), 'wss://eu.magmafoundry.org/p2p/worker-stream');

  // 3) Live RFC 6455 Reverse-WS Hub + One-Time Invite + Streaming Inference + Revocation
  const p2pPool = new P2PWorkerPool();
  const registry = new WorkerInviteRegistry({ persistPath: registryPath });
  const hub = new ReverseWorkerHub({ p2pPool, inviteRegistry: registry, sharedJoinToken: 'shared-tok-legacy' });

  const server = http.createServer((req, res) => {
    res.writeHead(404);
    res.end();
  });
  server.on('upgrade', (req, socket, head) => {
    hub.handleUpgrade(req, socket, head, '203.0.113.42');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const wsUrl = `ws://127.0.0.1:${port}/p2p/worker-stream`;

  const workerA = Wallet.createRandom();
  const workerB = Wallet.createRandom();

  const inv = registry.createInvite({ label: 'Gamer-RTX3070-Test', ttlSecs: 300 });
  assert.equal(inv.ok, true);
  assert.ok(inv.invite_code.startsWith('magma_inv_'));

  // Verify zero plaintext invite code persisted on disk
  const rawDisk = fs.readFileSync(registryPath, 'utf8');
  assert.equal(rawDisk.includes(inv.invite_code), false, 'Plaintext invite code must NEVER be stored on disk');

  // Connect Worker A via real Node 22 WebSocket & redeem one-time invite
  const wsA = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    wsA.addEventListener('open', resolve, { once: true });
    wsA.addEventListener('error', reject, { once: true });
  });

  const nowSecs = Math.floor(Date.now() / 1000);
  const hbA = await signHb(workerA, {
    endpoint: `reverse-ws://${workerA.address}`,
    gpu: 'NVIDIA GeForce RTX 3070 Laptop GPU',
    vram_total_mib: 8192,
    vram_free_mib: 7200,
    temp_c: 55,
    ac_power: true,
    max_class: 'LaptopGpu',
    tok_per_sec: 82.0,
    active_model: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    eligible_models: ['GEMMA4_4B_MULTIMODAL_Q4_K_M', 'HEALTHCARE_4B_MEDICAL_Q4_K_M'],
    hardware_fingerprint: 'fp-gamer-a',
    timestamp_secs: nowSecs,
    nonce: 1,
    active_jobs: 0,
    max_concurrent_jobs: 1,
  });

  const authOkPromise = waitForWsMessage(wsA, (m) => m.type === 'auth_ok');
  wsA.send(JSON.stringify({ type: 'auth', payload: hbA.payload, signature: hbA.signature, invite_code: inv.invite_code }));
  const authOk = await authOkPromise;
  assert.equal(authOk.type, 'auth_ok');
  assert.equal(authOk.invite_redeemed, true);
  assert.equal(hub.hasConnectedWorker(workerA.address), true);

  // Worker B attempts to reuse the SAME burned one-time invite -> MUST FAIL 401
  const wsB = new WebSocket(wsUrl);
  await new Promise((resolve) => wsB.addEventListener('open', resolve, { once: true }));
  const hbB = await signHb(workerB, {
    endpoint: `reverse-ws://${workerB.address}`,
    gpu: 'Fake Sybil GPU',
    vram_total_mib: 8192,
    vram_free_mib: 7200,
    temp_c: 50,
    ac_power: true,
    max_class: 'LaptopGpu',
    tok_per_sec: 50,
    active_model: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    eligible_models: ['GEMMA4_4B_MULTIMODAL_Q4_K_M'],
    hardware_fingerprint: 'fp-sybil-b',
    timestamp_secs: nowSecs,
    nonce: 1,
  });
  const authErrBPromise = waitForWsMessage(wsB, (m) => m.type === 'auth_error');
  wsB.send(JSON.stringify({ type: 'auth', payload: hbB.payload, signature: hbB.signature, invite_code: inv.invite_code }));
  const authErrB = await authErrBPromise;
  assert.equal(authErrB.status, 401);
  assert.match(authErrB.error, /already redeemed/i);

  // Live streaming inference over reverse-ws from Trust Node -> Worker A -> Trust Node
  wsA.addEventListener('message', (ev) => {
    const m = JSON.parse(String(ev.data || '{}'));
    if (m.type === 'infer_request') {
      wsA.send(JSON.stringify({ type: 'infer_event', request_id: m.request_id, event: { type: 'meta', gpu: 'RTX 3070', tempC: 57 } }));
      wsA.send(JSON.stringify({ type: 'infer_event', request_id: m.request_id, event: { type: 'delta', text: 'Hello ' } }));
      wsA.send(JSON.stringify({ type: 'infer_event', request_id: m.request_id, event: { type: 'delta', text: 'Magma!' } }));
      wsA.send(
        JSON.stringify({
          type: 'infer_event',
          request_id: m.request_id,
          event: { type: 'done', promptTokens: 8, completionTokens: 3, tokPerSec: 91.4, gpu: 'RTX 3070', tempC: 58 },
        })
      );
    }
  });

  const deltas = [];
  const res = await hub.dispatchInfer({
    peer: { worker: workerA.address, gpu: 'RTX 3070', temp_c: 55, tok_per_sec: 82 },
    modelId: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    system: 'Test',
    prompt: 'Hi',
    maxTokens: 32,
    onDelta: (chunk) => deltas.push(chunk),
  });
  assert.equal(res.fullText, 'Hello Magma!');
  assert.deepEqual(deltas, ['Hello ', 'Magma!']);
  assert.equal(res.tokPerSec, 91.4);

  // Reconnect Worker A WITHOUT invite code (purely via bound EIP-191 identity)
  wsA.close();
  await new Promise((r) => setTimeout(r, 80));
  const wsA2 = new WebSocket(wsUrl);
  await new Promise((resolve) => wsA2.addEventListener('open', resolve, { once: true }));
  const hbA2 = await signHb(workerA, { ...hbA.payload, nonce: 2, timestamp_secs: nowSecs + 1 });
  const reAuthPromise = waitForWsMessage(wsA2, (m) => m.type === 'auth_ok');
  wsA2.send(JSON.stringify({ type: 'auth', payload: hbA2.payload, signature: hbA2.signature }));
  const reAuth = await reAuthPromise;
  assert.equal(reAuth.type, 'auth_ok');
  assert.equal(reAuth.invite_redeemed, false);

  // Individual Revocation drops live socket immediately & blocks reconnect
  const closedPromise = new Promise((resolve) => wsA2.addEventListener('close', resolve, { once: true }));
  const rev = registry.revokeWorker(workerA.address);
  assert.equal(rev.ok, true);
  hub.disconnectWorker(workerA.address, 'Revoked in QA test');
  await closedPromise;
  assert.equal(hub.hasConnectedWorker(workerA.address), false);

  const wsA3 = new WebSocket(wsUrl);
  await new Promise((resolve) => wsA3.addEventListener('open', resolve, { once: true }));
  const hbA3 = await signHb(workerA, { ...hbA.payload, nonce: 3, timestamp_secs: nowSecs + 2 });
  const revokedErrPromise = waitForWsMessage(wsA3, (m) => m.type === 'auth_error');
  wsA3.send(JSON.stringify({ type: 'auth', payload: hbA3.payload, signature: hbA3.signature }));
  const revokedErr = await revokedErrPromise;
  assert.equal(revokedErr.status, 403);

  // 3b) Self-Service 1-Hour Device Pairing Queue (zero invite code -> auth_pending -> 1-click live approve!)
  const workerC = Wallet.createRandom();
  const wsC = new WebSocket(wsUrl);
  await new Promise((resolve) => wsC.addEventListener('open', resolve, { once: true }));
  const hbC = await signHb(workerC, {
    endpoint: `reverse-ws://${workerC.address}`,
    gpu: 'NVIDIA GeForce RTX 4070',
    vram_total_mib: 12288,
    vram_free_mib: 11800,
    temp_c: 44,
    ac_power: true,
    max_class: 'LaptopGpu',
    tok_per_sec: 110,
    active_model: 'GEMMA4_4B_MULTIMODAL_Q4_K_M',
    eligible_models: ['GEMMA4_4B_MULTIMODAL_Q4_K_M'],
    hardware_fingerprint: 'fp-gamer-c',
    timestamp_secs: nowSecs,
    nonce: 1,
  });
  const pendingPromise = waitForWsMessage(wsC, (m) => m.type === 'auth_pending');
  wsC.send(JSON.stringify({ type: 'auth', payload: hbC.payload, signature: hbC.signature }));
  const pendingMsg = await pendingPromise;
  assert.equal(pendingMsg.type, 'auth_pending');
  assert.match(pendingMsg.pairing_code, /^MAGMA-[0-9A-F]{4}$/);
  assert.equal(hub.hasConnectedWorker(workerC.address), false, 'Pending worker must NOT be active before Operator approves');

  const promotedAuthPromise = waitForWsMessage(wsC, (m) => m.type === 'auth_ok');
  const appRes = registry.approveWorker({ pairingCode: pendingMsg.pairing_code });
  assert.equal(appRes.ok, true);
  assert.equal(hub.promotePendingWorker(appRes.worker), true);
  const promotedAuth = await promotedAuthPromise;
  assert.equal(promotedAuth.operator_approved, true);
  assert.equal(hub.hasConnectedWorker(workerC.address), true, 'Approved worker must be promoted LIVE without restart');
  wsC.close();

  // 4) Syntax & Dashboard Security check (0 innerHTML / eval / CDN)
  for (const f of ['reverse-ws.mjs', 'magma-qvac-worker.mjs', 'magma-console-server.mjs']) {
    execFileSync(process.execPath, ['--check', path.join(__dirname, f)], { stdio: 'pipe' });
  }
  const dashHtml = fs.readFileSync(path.join(__dirname, 'worker-dashboard.html'), 'utf8');
  assert.equal(/innerHTML|\beval\(|cdn\.|unpkg\.com|googleapis\.com/i.test(dashHtml), false, 'Dashboard must be zero-XSS/zero-CDN');
  const opHtml = fs.readFileSync(path.resolve(__dirname, '..', 'site', 'operator', 'index.html'), 'utf8');
  assert.equal(/innerHTML|\beval\(|cdn\.|unpkg\.com|googleapis\.com/i.test(opHtml), false, 'Operator Console must be zero-XSS/zero-CDN');

  hub.close();
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(
    JSON.stringify(
      {
        ok: true,
        publicDemoInviteRevokeFailClosed403: 'PASS',
        gamingAutoPauseStateMachine: 'PASS',
        oneTimeInviteSha256OnlyAndBurn: 'PASS',
        reverseWsEip191HandshakeAndInferStream: 'PASS',
        reAuthWithoutInviteCode: 'PASS',
        singleWorkerRevocationLiveDrop: 'PASS',
        devicePairingPendingAndLivePromote: 'PASS',
        syntaxAndDashboardsSecurity: 'PASS',
      },
      null,
      2
    )
  );
}

run().catch((err) => {
  console.error('[TEST-REVERSE-WS] FAILED:', err);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
  process.exit(1);
});
