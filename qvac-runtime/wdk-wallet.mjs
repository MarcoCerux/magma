/**
 * Magma Tether WDK Non-Custodial EVM Wallet Adapter (`@tetherto/wdk-wallet-evm`)
 * - Real BIP-39 / BIP-44 (`m/44'/60'/0'/0/{index}`) derivation via Tether WDK
 * - Non-custodial contract transaction signing, broadcast, and confirmation wait
 * - Pure JSON-RPC read-only `eth_call` (zero dependency on `cast.exe` in WDK mode)
 * - NEVER logs seed phrases or private keys
 */
import WalletManagerEvm from '@tetherto/wdk-wallet-evm';
import { Interface, JsonRpcProvider, keccak256, toUtf8Bytes } from 'ethers';

const txQueues = new Map();

function sanitizeWalletError(err, seedPhrase = '') {
  let msg = err?.shortMessage || err?.reason || err?.message || String(err);
  if (seedPhrase && typeof seedPhrase === 'string' && seedPhrase.trim()) {
    msg = msg.split(seedPhrase.trim()).join('[REDACTED_MNEMONIC]');
  }
  return msg
    .replace(/--private-key\s+\S+/gi, '--private-key [REDACTED]')
    .replace(/--mnemonic\s+["']?[^"'\n]+["']?/gi, '--mnemonic [REDACTED]');
}

/**
 * Generates a fresh 12-word BIP-39 mnemonic phrase using Tether WDK.
 */
export function generateWdkMnemonic() {
  return WalletManagerEvm.getRandomSeedPhrase(12);
}

/**
 * Validates whether a BIP-39 mnemonic phrase is syntactically valid.
 */
export function isValidWdkMnemonic(seedPhrase) {
  return typeof seedPhrase === 'string' && WalletManagerEvm.isValidSeedPhrase(seedPhrase.trim());
}

/**
 * Creates a Tether WDK `WalletManagerEvm` instance from a BIP-39 seed phrase.
 */
export function createWdkManager({ seedPhrase, rpcUrl } = {}) {
  const normalized = typeof seedPhrase === 'string' ? seedPhrase.trim() : '';
  if (!normalized || !WalletManagerEvm.isValidSeedPhrase(normalized)) {
    throw new Error('Invalid or missing BIP-39 seed phrase for Tether WDK wallet.');
  }
  const config = rpcUrl ? { provider: rpcUrl } : {};
  return new WalletManagerEvm(normalized, config);
}

/**
 * Derives `count` deterministic EIP-55 EVM addresses (`m/44'/60'/0'/0/{0..count-1}`)
 * using Tether WDK and immediately disposes in-memory key material afterwards.
 */
export async function deriveWdkAddresses(seedPhrase, count = 5) {
  const safeCount = Math.max(1, Number(count || 5));
  const manager = createWdkManager({ seedPhrase });
  try {
    const addresses = [];
    for (let i = 0; i < safeCount; i += 1) {
      const account = await manager.getAccount(i);
      addresses.push(await account.getAddress());
    }
    return addresses;
  } finally {
    manager.dispose();
  }
}

/**
 * Converts Foundry-style ABI signatures (e.g. `balanceOf(address)(uint256)` or
 * `approve(address,uint256)`) into valid ethers human-readable ABI fragments.
 */
export function normalizeAbiFragment(abiSignature) {
  const sig = String(abiSignature || '').trim();
  if (!sig) throw new Error('ABI signature is required');
  if (sig.startsWith('function ')) return sig;

  // Match `fnName(inputTypes)(outputTypes)`
  const viewMatch = sig.match(/^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)\(([^)]*)\)$/);
  if (viewMatch) {
    const [, name, inputs, outputs] = viewMatch;
    return `function ${name}(${inputs}) view returns (${outputs})`;
  }

  // Match `fnName(inputTypes)`
  const writeMatch = sig.match(/^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)$/);
  if (writeMatch) {
    const [, name, inputs] = writeMatch;
    return `function ${name}(${inputs})`;
  }

  return `function ${sig}`;
}

function extractFunctionName(abiSignature) {
  const sig = String(abiSignature || '').trim().replace(/^function\s+/, '');
  const idx = sig.indexOf('(');
  if (idx <= 0) throw new Error(`Invalid ABI signature: ${abiSignature}`);
  return sig.slice(0, idx).trim();
}

function parseArgValue(arg, paramType) {
  if (paramType === 'bool') {
    if (typeof arg === 'boolean') return arg;
    if (typeof arg === 'string') return arg.trim().toLowerCase() === 'true';
    return Boolean(arg);
  }
  if (paramType.endsWith('[]')) {
    const baseType = paramType.slice(0, -2);
    if (Array.isArray(arg)) {
      return arg.map((item) => parseArgValue(item, baseType));
    }
    if (typeof arg === 'string') {
      const trimmed = arg.trim();
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        const inner = trimmed.slice(1, -1).trim();
        if (!inner) return [];
        return inner.split(',').map((item) => parseArgValue(item.trim().replace(/^["']|["']$/g, ''), baseType));
      }
    }
  }
  if (/^u?int(\d*)$/.test(paramType)) {
    if (typeof arg === 'bigint') return arg;
    return BigInt(String(arg));
  }
  return arg;
}

export function encodeContractCalldata(abiSignature, args = []) {
  const fragment = normalizeAbiFragment(abiSignature);
  const fnName = extractFunctionName(abiSignature);
  const iface = new Interface([fragment]);
  const fn = iface.getFunction(fnName);
  const normalizedArgs = (args || []).map((val, idx) => {
    const input = fn?.inputs?.[idx];
    return input ? parseArgValue(val, input.type) : val;
  });
  return {
    iface,
    fnName,
    data: iface.encodeFunctionData(fnName, normalizedArgs),
  };
}

/**
 * Serializes transaction sends per `(rpcUrl, accountIndex)` so consecutive
 * non-custodial transactions from the same account never collide on nonce.
 */
function enqueueAccountTx(queueKey, taskFn) {
  const prev = txQueues.get(queueKey) || Promise.resolve();
  const next = prev.then(taskFn, taskFn);
  const cleanup = next.finally(() => {
    if (txQueues.get(queueKey) === cleanup) {
      txQueues.delete(queueKey);
    }
  });
  txQueues.set(queueKey, cleanup);
  return next;
}

/**
 * Encodes ABI calldata, signs non-custodially with Tether WDK (`@tetherto/wdk-wallet-evm`),
 * broadcasts to `rpcUrl`, waits for block confirmation receipt, and returns `txHash`.
 */
export async function wdkSendContractTx({
  seedPhrase,
  rpcUrl,
  index = 0,
  to,
  abiSignature,
  args = [],
  waitIntervalMs = 1500,
  waitTimeoutMs = 120000,
} = {}) {
  if (!rpcUrl) throw new Error('rpcUrl is required for wdkSendContractTx');
  if (!to) throw new Error('Target contract address `to` is required for wdkSendContractTx');

  const safeIndex = Math.max(0, Number(index || 0));
  const queueKey = `${rpcUrl}::${safeIndex}`;

  return await enqueueAccountTx(queueKey, async () => {
    const manager = createWdkManager({ seedPhrase, rpcUrl });
    try {
      const account = await manager.getAccount(safeIndex);
      const { data } = encodeContractCalldata(abiSignature, args);

      const { hash } = await account.sendTransaction({
        to,
        value: 0n,
        data,
      });

      const receipt = await account.waitForTransaction(hash, {
        target: 'confirmed',
        interval: waitIntervalMs,
        timeout: waitTimeoutMs,
      });

      if (!receipt || receipt.finality === 'dropped') {
        throw new Error(`WDK transaction dropped (${hash})`);
      }
      if (receipt.success === false) {
        throw new Error(`WDK transaction reverted on-chain (${hash})`);
      }

      return hash;
    } catch (err) {
      throw new Error(`WDK tx failed (${abiSignature}): ${sanitizeWalletError(err, seedPhrase)}`);
    } finally {
      manager.dispose();
    }
  });
}

/**
 * Pure JSON-RPC read-only contract call (`eth_call`) with zero private keys
 * and zero dependency on external `cast.exe`.
 */
export async function wdkCallContract({ rpcUrl, to, abiSignature, args = [] } = {}) {
  if (!rpcUrl) throw new Error('rpcUrl is required for wdkCallContract');
  if (!to) throw new Error('Target contract address `to` is required for wdkCallContract');

  const provider = new JsonRpcProvider(rpcUrl);
  try {
    const { iface, fnName, data } = encodeContractCalldata(abiSignature, args);
    const raw = await provider.call({ to, data });
    const decoded = iface.decodeFunctionResult(fnName, raw);
    if (decoded.length === 1) return decoded[0];
    return Array.from(decoded);
  } catch (err) {
    throw new Error(`WDK call failed (${abiSignature}): ${sanitizeWalletError(err)}`);
  } finally {
    provider.destroy();
  }
}

/**
 * Pure JS Keccak-256 hash of a UTF-8 string (equivalent to `cast keccak`).
 */
export function wdkKeccak(text) {
  return keccak256(toUtf8Bytes(String(text || '')));
}
