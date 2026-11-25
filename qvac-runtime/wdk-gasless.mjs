/**
 * Magma Tether WDK Gasless ERC-4337 Adapter (`@tetherto/wdk-wallet-evm-erc-4337`)
 * - Zero-ETH onboarding on EVM L2 (Arbitrum Sepolia / EVM) via Safe 4337 Smart Accounts
 * - Supports both Sponsored Paymaster (`isSponsored: true`) and ERC-20 USDt Paymaster (`paymasterToken`)
 * - Deterministic Smart Account derivation (`m/44'/60'/0'/0/{index}` -> counterfactual Safe v0.3.0)
 * - NEVER logs seed phrases, private keys, or bundler/paymaster API keys
 */
import WalletManagerEvmErc4337 from '@tetherto/wdk-wallet-evm-erc-4337';
import { encodeContractCalldata } from './wdk-wallet.mjs';

export const DEFAULT_ENTRYPOINT_V07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
export const DEFAULT_SAFE_MODULES_VERSION = '0.3.0';
export const DEFAULT_L2_CHAIN_ID = 421614; // Arbitrum Sepolia

export const REQUIRED_GASLESS_BASE_VARS = Object.freeze([
  'MAGMA_RPC_URL',
  'MAGMA_BUNDLER_URL',
  'MAGMA_PAYMASTER_URL',
  'MAGMA_PAYMASTER_ADDRESS',
  'MAGMA_ENTRY_POINT_ADDRESS',
]);

const gaslessTxQueues = new Map();

function sanitizeGaslessError(err, seedPhrase = '', gaslessConfig = null) {
  let msg = err?.shortMessage || err?.reason || err?.message || String(err);
  if (seedPhrase && typeof seedPhrase === 'string' && seedPhrase.trim()) {
    msg = msg.split(seedPhrase.trim()).join('[REDACTED_MNEMONIC]');
  }
  if (gaslessConfig) {
    for (const sensitiveUrl of [gaslessConfig.bundlerUrl, gaslessConfig.paymasterUrl]) {
      if (sensitiveUrl && typeof sensitiveUrl === 'string' && sensitiveUrl.trim()) {
        msg = msg.split(sensitiveUrl.trim()).join('[REDACTED_AA_ENDPOINT]');
      }
    }
  }
  return msg
    .replace(/([?&](?:api[_-]?key|apikey|token|key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/--private-key\s+\S+/gi, '--private-key [REDACTED]')
    .replace(/--mnemonic\s+["']?[^"'\n]+["']?/gi, '--mnemonic [REDACTED]')
    .replace(/0x[0-9a-fA-F]{64}/g, '0x[REDACTED]');
}

function disposeManagerSafe(manager) {
  try {
    manager?.dispose();
  } catch {}
  try {
    if (manager?._provider && typeof manager._provider.destroy === 'function') {
      manager._provider.destroy();
    }
  } catch {}
}

/**
 * Fail-fast validation of Tether WDK ERC-4337 gasless environment variables.
 * Error messages ONLY list missing variable names — NEVER values, seed phrases, or API keys.
 */
export function validateGaslessConfig(env = process.env) {
  const isSponsored = ['true', '1', 'yes'].includes(
    String(env?.MAGMA_IS_SPONSORED || '').trim().toLowerCase()
  );

  const required = [...REQUIRED_GASLESS_BASE_VARS];
  if (!isSponsored) {
    required.push('MAGMA_PAYMASTER_TOKEN_ADDRESS');
  }

  const missing = [];
  for (const key of required) {
    const val = env ? env[key] : undefined;
    if (typeof val !== 'string' || val.trim() === '') {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required Magma ERC-4337 gasless environment variable(s): ${missing.join(', ')}. ` +
        `Generate .env.arbitrum-sepolia via qvac-runtime/wdk-keygen.mjs --network arbitrum-sepolia (see .env.example).`
    );
  }

  const parsedChainId = Number(env.MAGMA_CHAIN_ID || DEFAULT_L2_CHAIN_ID);
  const chainId = Number.isFinite(parsedChainId) && parsedChainId > 0 ? parsedChainId : DEFAULT_L2_CHAIN_ID;
  const safeModulesVersion = String(env.MAGMA_SAFE_MODULES_VERSION || DEFAULT_SAFE_MODULES_VERSION).trim();
  const paymasterTokenAddress =
    typeof env.MAGMA_PAYMASTER_TOKEN_ADDRESS === 'string' && env.MAGMA_PAYMASTER_TOKEN_ADDRESS.trim()
      ? env.MAGMA_PAYMASTER_TOKEN_ADDRESS.trim()
      : '';
  const sponsorshipPolicyId =
    typeof env.MAGMA_SPONSORSHIP_POLICY_ID === 'string' && env.MAGMA_SPONSORSHIP_POLICY_ID.trim()
      ? env.MAGMA_SPONSORSHIP_POLICY_ID.trim()
      : undefined;

  let transferMaxFee = 10_000_000n;
  if (typeof env.MAGMA_TRANSFER_MAX_FEE === 'string' && env.MAGMA_TRANSFER_MAX_FEE.trim()) {
    try {
      transferMaxFee = BigInt(env.MAGMA_TRANSFER_MAX_FEE.trim());
    } catch {
      transferMaxFee = 10_000_000n;
    }
  }

  const chainName =
    typeof env.MAGMA_CHAIN_NAME === 'string' && env.MAGMA_CHAIN_NAME.trim()
      ? env.MAGMA_CHAIN_NAME.trim()
      : chainId === 421614
        ? 'Arbitrum Sepolia'
        : chainId === 11155111
          ? 'Ethereum Sepolia'
          : `EVM Chain ${chainId}`;

  return {
    chainId,
    chainName,
    rpcUrl: env.MAGMA_RPC_URL.trim(),
    bundlerUrl: env.MAGMA_BUNDLER_URL.trim(),
    paymasterUrl: env.MAGMA_PAYMASTER_URL.trim(),
    paymasterAddress: env.MAGMA_PAYMASTER_ADDRESS.trim(),
    entryPointAddress: env.MAGMA_ENTRY_POINT_ADDRESS.trim(),
    safeModulesVersion,
    isSponsored,
    paymasterTokenAddress,
    sponsorshipPolicyId,
    transferMaxFee,
  };
}

/**
 * Builds the exact `EvmErc4337WalletConfig` expected by `@tetherto/wdk-wallet-evm-erc-4337`
 * and returns a `WalletManagerEvmErc4337` instance.
 */
export function createWdkGaslessManager({ seedPhrase, gaslessConfig } = {}) {
  const normalizedSeed = typeof seedPhrase === 'string' ? seedPhrase.trim() : '';
  if (!normalizedSeed || !WalletManagerEvmErc4337.isValidSeedPhrase(normalizedSeed)) {
    throw new Error('Invalid or missing BIP-39 seed phrase for Tether WDK ERC-4337 gasless wallet.');
  }
  if (!gaslessConfig || !gaslessConfig.rpcUrl || !gaslessConfig.bundlerUrl || !gaslessConfig.paymasterUrl) {
    throw new Error('Incomplete ERC-4337 gaslessConfig passed to createWdkGaslessManager.');
  }

  const baseConfig = {
    chainId: Number(gaslessConfig.chainId || DEFAULT_L2_CHAIN_ID),
    provider: gaslessConfig.rpcUrl,
    bundlerUrl: gaslessConfig.bundlerUrl,
    paymasterUrl: gaslessConfig.paymasterUrl,
    safeModulesVersion: gaslessConfig.safeModulesVersion || DEFAULT_SAFE_MODULES_VERSION,
  };

  let wdkConfig;
  if (gaslessConfig.isSponsored) {
    wdkConfig = {
      ...baseConfig,
      isSponsored: true,
      ...(gaslessConfig.sponsorshipPolicyId ? { sponsorshipPolicyId: gaslessConfig.sponsorshipPolicyId } : {}),
    };
  } else {
    if (!gaslessConfig.paymasterAddress || !gaslessConfig.paymasterTokenAddress) {
      throw new Error('ERC-20 paymaster mode requires paymasterAddress and paymasterTokenAddress.');
    }
    const maxFee = gaslessConfig.transferMaxFee ?? 10_000_000n;
    wdkConfig = {
      ...baseConfig,
      isSponsored: false,
      paymasterAddress: gaslessConfig.paymasterAddress,
      paymasterToken: { address: gaslessConfig.paymasterTokenAddress },
      transferMaxFee: maxFee,
      transactionMaxFee: maxFee,
    };
  }

  return new WalletManagerEvmErc4337(normalizedSeed, wdkConfig);
}

/**
 * Derives `count` deterministic ERC-4337 Safe Smart Account addresses (`m/44'/60'/0'/0/{0..count-1}`)
 * using Tether WDK and immediately wipes key material via `manager.dispose()`.
 */
export async function deriveGaslessSmartAddresses(seedPhrase, gaslessConfig, count = 5) {
  const safeCount = Math.max(1, Number(count || 5));
  const manager = createWdkGaslessManager({ seedPhrase, gaslessConfig });
  try {
    const addresses = [];
    for (let i = 0; i < safeCount; i += 1) {
      const account = await manager.getAccount(i);
      addresses.push(await account.getAddress());
    }
    return addresses;
  } catch (err) {
    throw new Error(`Failed to derive ERC-4337 Smart Account addresses: ${sanitizeGaslessError(err, seedPhrase, gaslessConfig)}`);
  } finally {
    disposeManagerSafe(manager);
  }
}

function enqueueGaslessTx(queueKey, taskFn) {
  const prev = gaslessTxQueues.get(queueKey) || Promise.resolve();
  const next = prev.then(taskFn, taskFn);
  const cleanup = next.finally(() => {
    if (gaslessTxQueues.get(queueKey) === cleanup) {
      gaslessTxQueues.delete(queueKey);
    }
  });
  gaslessTxQueues.set(queueKey, cleanup);
  return next;
}

/**
 * Encodes ABI calldata and sends a gasless ERC-4337 UserOperation via Tether WDK
 * (`@tetherto/wdk-wallet-evm-erc-4337`) requiring ZERO native ETH on the Smart Account.
 */
export async function wdkGaslessSendContractTx({
  seedPhrase,
  gaslessConfig,
  index = 0,
  to,
  abiSignature,
  args = [],
  waitIntervalMs = 2000,
  waitTimeoutMs = 120000,
} = {}) {
  if (!to) throw new Error('Target contract address `to` is required for wdkGaslessSendContractTx');
  if (!gaslessConfig?.rpcUrl) throw new Error('gaslessConfig.rpcUrl is required for wdkGaslessSendContractTx');

  const safeIndex = Math.max(0, Number(index || 0));
  const queueKey = `erc4337::${gaslessConfig.rpcUrl}::${safeIndex}`;

  return await enqueueGaslessTx(queueKey, async () => {
    const manager = createWdkGaslessManager({ seedPhrase, gaslessConfig });
    try {
      const account = await manager.getAccount(safeIndex);
      const { data } = encodeContractCalldata(abiSignature, args);

      const { hash } = await account.sendTransaction({
        to,
        value: 0n,
        data,
      });

      if (typeof account.waitForTransaction === 'function') {
        const receipt = await account.waitForTransaction(hash, {
          target: 'confirmed',
          interval: waitIntervalMs,
          timeout: waitTimeoutMs,
        });
        if (!receipt || receipt.finality === 'dropped') {
          throw new Error(`ERC-4337 UserOperation dropped (${hash})`);
        }
        if (receipt.success === false) {
          throw new Error(`ERC-4337 UserOperation reverted on-chain (${hash})`);
        }
        return receipt.receipt?.hash || hash;
      }

      return hash;
    } catch (err) {
      throw new Error(
        `WDK ERC-4337 gasless tx failed (${abiSignature}): ${sanitizeGaslessError(err, seedPhrase, gaslessConfig)}`
      );
    } finally {
      disposeManagerSafe(manager);
    }
  });
}

/**
 * Quotes the estimated gasless fee for an ERC-4337 contract UserOperation.
 */
export async function quoteGaslessContractTx({
  seedPhrase,
  gaslessConfig,
  index = 0,
  to,
  abiSignature,
  args = [],
} = {}) {
  if (!to) throw new Error('Target contract address `to` is required for quoteGaslessContractTx');

  const safeIndex = Math.max(0, Number(index || 0));
  const manager = createWdkGaslessManager({ seedPhrase, gaslessConfig });
  try {
    const account = await manager.getAccount(safeIndex);
    const { data } = encodeContractCalldata(abiSignature, args);
    const quote = await account.quoteSendTransaction({
      to,
      value: 0n,
      data,
    });
    return {
      fee: quote?.fee ?? 0n,
      isSponsored: Boolean(gaslessConfig.isSponsored),
    };
  } catch (err) {
    throw new Error(
      `WDK ERC-4337 quote failed (${abiSignature}): ${sanitizeGaslessError(err, seedPhrase, gaslessConfig)}`
    );
  } finally {
    disposeManagerSafe(manager);
  }
}
