/**
 * Magma Signed Release Auto-Updater (SHA-256 + EIP-191 + Atomic Swap & Auto-Rollback)
 * Pure ESM module — zero external npm installs (uses node:crypto, node:fs, and ethers).
 * NEVER logs seed phrases or private keys.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HDNodeWallet, verifyMessage } from 'ethers';

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;

/**
 * Generates the exact canonical EIP-191 release manifest payload string (identical to Rust).
 */
export function canonicalManifestMessage(manifest = {}) {
  const version = String(manifest.version || '').trim();
  const channel = String(manifest.channel || '').trim();
  const platform = String(manifest.platform || '').trim();
  const artifactName = String(manifest.artifact_name || '').trim();
  const sha256 = String(manifest.sha256 || '').trim().toLowerCase();
  const url = String(manifest.url || '').trim();
  return `magma-release:v1|${version}|${channel}|${platform}|${artifactName}|${sha256}|${url}`;
}

/**
 * Signs a release manifest with EIP-191 `personal_sign` using BIP-44 `m/44'/60'/0'/0/{index}`.
 * Never logs or exposes the seed phrase or private key.
 */
export async function signReleaseManifest({ seedPhrase, index = 0, manifest = {} } = {}) {
  const normalizedSeed = typeof seedPhrase === 'string' ? seedPhrase.trim() : '';
  if (!normalizedSeed) {
    throw new Error('BIP-39 seed phrase is required to sign release manifest.');
  }

  const safeIndex = Math.max(0, Number(index ?? 0));
  let wallet;
  try {
    wallet = HDNodeWallet.fromPhrase(normalizedSeed, undefined, `m/44'/60'/0'/0/${safeIndex}`);
  } catch {
    throw new Error('Invalid BIP-39 seed phrase for release manifest signing.');
  }

  const normalizedManifest = {
    version: String(manifest.version || '').trim(),
    channel: String(manifest.channel || 'pilot').trim(),
    platform: String(manifest.platform || '').trim(),
    artifact_name: String(manifest.artifact_name || '').trim(),
    sha256: String(manifest.sha256 || '').trim().toLowerCase(),
    url: String(manifest.url || '').trim(),
  };

  const message = canonicalManifestMessage(normalizedManifest);
  const signature = await wallet.signMessage(message);

  return {
    manifest: {
      ...normalizedManifest,
      signature,
      signer: wallet.address,
    },
    signature,
    signer: wallet.address,
  };
}

/**
 * Verifies release manifest schema, SemVer, 64-hex SHA-256, and EIP-191 signature
 * against `expectedSignerAddr` (case-insensitive).
 */
export function verifyReleaseManifest({ manifest, expectedSignerAddr } = {}) {
  if (!manifest || typeof manifest !== 'object') {
    return { verified: false, signer: null, reason: 'Missing release manifest object' };
  }

  const requiredFields = ['version', 'channel', 'platform', 'artifact_name', 'sha256', 'url', 'signature'];
  for (const field of requiredFields) {
    if (typeof manifest[field] !== 'string' || manifest[field].trim() === '') {
      return { verified: false, signer: null, reason: `Missing required manifest field: ${field}` };
    }
  }

  if (!SEMVER_RE.test(manifest.version.trim())) {
    return { verified: false, signer: null, reason: `Invalid SemVer version: ${manifest.version}` };
  }

  if (!SHA256_RE.test(manifest.sha256.trim())) {
    return { verified: false, signer: null, reason: 'Invalid sha256: expected exactly 64 hex characters' };
  }

  const targetSigner = String(expectedSignerAddr || '').trim();
  if (!targetSigner) {
    return { verified: false, signer: null, reason: 'expectedSignerAddr is required to verify manifest' };
  }

  try {
    const message = canonicalManifestMessage(manifest);
    const recovered = verifyMessage(message, manifest.signature.trim());
    if (recovered.toLowerCase() !== targetSigner.toLowerCase()) {
      return {
        verified: false,
        signer: recovered,
        reason: 'EIP-191 signature signer does not match expected governance release signer',
      };
    }
    return { verified: true, signer: recovered, reason: '' };
  } catch {
    return { verified: false, signer: null, reason: 'Malformed or invalid EIP-191 manifest signature' };
  }
}

function parseSemver(verStr) {
  const m = String(verStr || '').trim().match(SEMVER_RE);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
  };
}

function comparePrerelease(a, b) {
  if (a === b) return 0;
  if (!a && b) return 1; // stable > prerelease
  if (a && !b) return -1;
  const partsA = a.split('.');
  const partsB = b.split('.');
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= partsA.length) return -1;
    if (i >= partsB.length) return 1;
    const pa = partsA[i];
    const pb = partsB[i];
    const numA = /^\d+$/.test(pa) ? Number(pa) : null;
    const numB = /^\d+$/.test(pb) ? Number(pb) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA > numB ? 1 : -1;
    } else if (pa !== pb) {
      return pa > pb ? 1 : -1;
    }
  }
  return 0;
}

/**
 * Compares SemVer versions `vX.Y.Z(-pre)?` (e.g. `v0.3.0-p2p` vs `v0.4.0-pilot`).
 */
export function compareSemver(currentVer, candidateVer) {
  const current = String(currentVer || '').trim();
  const candidate = String(candidateVer || '').trim();
  const cur = parseSemver(current);
  const cand = parseSemver(candidate);

  if (!cur || !cand) {
    return { updateAvailable: false, current, candidate };
  }

  let cmp = 0;
  if (cand.major !== cur.major) cmp = cand.major > cur.major ? 1 : -1;
  else if (cand.minor !== cur.minor) cmp = cand.minor > cur.minor ? 1 : -1;
  else if (cand.patch !== cur.patch) cmp = cand.patch > cur.patch ? 1 : -1;
  else cmp = comparePrerelease(cand.prerelease, cur.prerelease);

  return {
    updateAvailable: cmp > 0,
    current,
    candidate,
  };
}

/**
 * Computes real SHA-256 of a file on disk and compares case-insensitively with `expectedSha256`.
 */
export function verifyFileSha256(filePath, expectedSha256) {
  const expected = String(expectedSha256 || '').trim().toLowerCase();
  if (!SHA256_RE.test(expected)) {
    return { valid: false, actual: null, expected, reason: 'Invalid expected SHA-256 format' };
  }
  if (!filePath || !fs.existsSync(filePath)) {
    return { valid: false, actual: null, expected, reason: `File not found: ${filePath}` };
  }
  const buf = fs.readFileSync(filePath);
  const actual = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
  return {
    valid: actual === expected,
    actual,
    expected,
  };
}

/**
 * Applies an atomic release binary/artifact update with mandatory pre-swap SHA-256 verification,
 * backup creation, post-swap integrity check (`SHA-256` + optional `postSwapVerifyFn`),
 * and automatic rollback on any failure.
 */
export async function applyAtomicUpdate({
  targetPath,
  stagedPath,
  expectedSha256,
  backupPath,
  postSwapVerifyFn,
} = {}) {
  if (!targetPath || !stagedPath) {
    return { applied: false, rolledBack: false, reason: 'targetPath and stagedPath are required' };
  }

  // 1. Pre-swap SHA-256 check: NEVER touch targetPath if staged file is invalid
  const preCheck = verifyFileSha256(stagedPath, expectedSha256);
  if (!preCheck.valid) {
    return {
      applied: false,
      rolledBack: false,
      reason: `Pre-swap SHA-256 verification failed (target untouched): expected=${preCheck.expected}, actual=${preCheck.actual}`,
    };
  }

  const resolvedBackupPath = backupPath || `${targetPath}.bak`;
  const hadOriginal = fs.existsSync(targetPath);

  // 2. Backup existing targetPath
  if (hadOriginal) {
    fs.mkdirSync(path.dirname(resolvedBackupPath), { recursive: true });
    fs.copyFileSync(targetPath, resolvedBackupPath);
  } else {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const rollback = (reason) => {
    try {
      if (hadOriginal && fs.existsSync(resolvedBackupPath)) {
        fs.copyFileSync(resolvedBackupPath, targetPath);
      } else if (!hadOriginal && fs.existsSync(targetPath)) {
        fs.rmSync(targetPath, { force: true });
      }
    } catch {}
    return {
      applied: false,
      rolledBack: true,
      reason,
    };
  };

  // 3. Swap staged artifact into targetPath
  try {
    fs.copyFileSync(stagedPath, targetPath);
  } catch (err) {
    return rollback(`Swap write failed: ${err?.message || String(err)}`);
  }

  // 4. Post-swap SHA-256 + optional custom verification hook -> auto-rollback on any failure
  try {
    const postCheck = verifyFileSha256(targetPath, expectedSha256);
    if (!postCheck.valid) {
      return rollback('Post-swap SHA-256 verification failed');
    }

    if (typeof postSwapVerifyFn === 'function') {
      const ok = await postSwapVerifyFn(targetPath);
      if (ok === false) {
        return rollback('Post-swap verification hook returned false');
      }
    }
  } catch (err) {
    return rollback(`Post-swap verification failed: ${err?.message || String(err)}`);
  }

  return {
    applied: true,
    rolledBack: false,
    targetPath,
    backupPath: hadOriginal ? resolvedBackupPath : null,
    sha256: preCheck.expected,
  };
}
