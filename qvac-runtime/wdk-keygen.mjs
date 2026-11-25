/**
 * Magma Tether WDK Keygen CLI (BIP-39 Non-Custodial Wallet Generator for Sepolia & Arbitrum Sepolia ERC-4337)
 *
 * Usage:
 *   node qvac-runtime/wdk-keygen.mjs                           # Default: Ethereum Sepolia (.env.sepolia)
 *   node qvac-runtime/wdk-keygen.mjs --network arbitrum-sepolia # L2 Gasless ERC-4337 (.env.arbitrum-sepolia)
 *
 * - Generates a fresh 12-word BIP-39 mnemonic via `@tetherto/wdk-wallet-evm`
 * - NEVER overwrites an existing `.env.*` file
 * - Prints ONLY derived public EVM / Safe Smart Account addresses & faucet links to stdout
 * - NEVER prints the seed phrase or any private key to stdout/stderr
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveWdkAddresses, generateWdkMnemonic } from './wdk-wallet.mjs';
import {
  DEFAULT_ENTRYPOINT_V07,
  DEFAULT_L2_CHAIN_ID,
  DEFAULT_SAFE_MODULES_VERSION,
  deriveGaslessSmartAddresses,
} from './wdk-gasless.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export async function generateSepoliaEnvFile({
  targetPath = path.join(ROOT, '.env.sepolia'),
  rpcUrl = 'https://ethereum-sepolia-rpc.publicnode.com',
  explorerUrl = 'https://sepolia.etherscan.io',
} = {}) {
  if (fs.existsSync(targetPath)) {
    throw new Error(
      `Refusing to overwrite existing file: ${targetPath}. Remove or back it up manually if you want a new wallet.`
    );
  }

  const mnemonic = generateWdkMnemonic();
  const addresses = await deriveWdkAddresses(mnemonic, 5);

  const envContent = [
    '# ==============================================================================',
    '# MAGMA (magma.crypto) — Sepolia Testnet + Tether WDK Local Secrets (.env.sepolia)',
    '# GENERATED LOCALLY — GITIGNORED — NEVER COMMIT THIS FILE!',
    '# ==============================================================================',
    'MAGMA_CLIENT_PROFILE=sepolia-alpha',
    'MAGMA_CONSOLE_PORT=7710',
    'MAGMA_CHAIN_ID=11155111',
    'MAGMA_CHAIN_NAME="Ethereum Sepolia"',
    `MAGMA_RPC_URL=${rpcUrl}`,
    `MAGMA_EXPLORER_URL=${explorerUrl}`,
    '',
    '# Popola dopo il deploy su Sepolia (contracts/script/DeployTestnetMagma.s.sol):',
    'MAGMA_USDT_ADDR=0x<DEPLOYED_SEPOLIA_MOCK_USDT_ADDRESS>',
    'MAGMA_ESCROW_ADDR=0x<DEPLOYED_SEPOLIA_MAGMA_ESCROW_ADDRESS>',
    '',
    '# Tether WDK BIP-39 non-custodial seed phrase (m/44\'/60\'/0\'/0/{0..4})',
    `MAGMA_WDK_SEED_PHRASE="${mnemonic}"`,
    'MAGMA_WDK_SINGLE_ACCOUNT=true',
    '',
    '# Opzionale: Etherscan API key per verifica contratti su Sepolia',
    '# MAGMA_ETHERSCAN_API_KEY=<YOUR_ETHERSCAN_API_KEY>',
    '',
  ].join('\n');

  fs.writeFileSync(targetPath, envContent, { encoding: 'utf8', mode: 0o600 });

  return {
    network: 'sepolia',
    targetPath,
    addresses: {
      deployer_gov: addresses[0],
      operator: addresses[1],
      staker: addresses[2],
      worker: addresses[3],
      client: addresses[4],
    },
  };
}

export async function generateArbitrumSepoliaEnvFile({
  targetPath = path.join(ROOT, '.env.arbitrum-sepolia'),
  rpcUrl = 'https://sepolia-rollup.arbitrum.io/rpc',
  explorerUrl = 'https://sepolia.arbiscan.io',
} = {}) {
  if (fs.existsSync(targetPath)) {
    throw new Error(
      `Refusing to overwrite existing file: ${targetPath}. Remove or back it up manually if you want a new wallet.`
    );
  }

  const mnemonic = generateWdkMnemonic();
  const eoaAddresses = await deriveWdkAddresses(mnemonic, 5);
  const smartAddresses = await deriveGaslessSmartAddresses(
    mnemonic,
    {
      chainId: DEFAULT_L2_CHAIN_ID,
      rpcUrl,
      bundlerUrl: 'https://bundler.placeholder.invalid',
      paymasterUrl: 'https://paymaster.placeholder.invalid',
      safeModulesVersion: DEFAULT_SAFE_MODULES_VERSION,
      isSponsored: true,
    },
    5
  );

  const envContent = [
    '# ==============================================================================',
    '# MAGMA (magma.crypto) — Arbitrum Sepolia L2 + Tether WDK Gasless ERC-4337',
    '# GENERATED LOCALLY — GITIGNORED — NEVER COMMIT THIS FILE!',
    '# ==============================================================================',
    'MAGMA_CLIENT_PROFILE=arbitrum-sepolia-gasless',
    'MAGMA_CONSOLE_PORT=7710',
    `MAGMA_CHAIN_ID=${DEFAULT_L2_CHAIN_ID}`,
    'MAGMA_CHAIN_NAME="Arbitrum Sepolia"',
    `MAGMA_RPC_URL=${rpcUrl}`,
    `MAGMA_EXPLORER_URL=${explorerUrl}`,
    '',
    '# Popola dopo il deploy su Arbitrum Sepolia (scripts/deploy-arbitrum-sepolia.ps1):',
    'MAGMA_USDT_ADDR=0x<DEPLOYED_ARB_SEPOLIA_MOCK_USDT_ADDRESS>',
    'MAGMA_ESCROW_ADDR=0x<DEPLOYED_ARB_SEPOLIA_MAGMA_ESCROW_ADDRESS>',
    '',
    '# Tether WDK BIP-39 non-custodial seed phrase (m/44\'/60\'/0\'/0/{0..4})',
    `MAGMA_WDK_SEED_PHRASE="${mnemonic}"`,
    'MAGMA_WDK_SINGLE_ACCOUNT=true',
    '',
    '# --- ERC-4337 Account Abstraction & Zero-ETH Paymaster (Candide / Pimlico) ---',
    `MAGMA_ENTRY_POINT_ADDRESS=${DEFAULT_ENTRYPOINT_V07}`,
    `MAGMA_SAFE_MODULES_VERSION=${DEFAULT_SAFE_MODULES_VERSION}`,
    'MAGMA_IS_SPONSORED=true',
    'MAGMA_BUNDLER_URL=https://api.pimlico.io/v2/421614/rpc?apikey=<YOUR_BUNDLER_API_KEY>',
    'MAGMA_PAYMASTER_URL=https://api.pimlico.io/v2/421614/rpc?apikey=<YOUR_PAYMASTER_API_KEY>',
    'MAGMA_PAYMASTER_ADDRESS=0x<CANDIDE_OR_PIMLICO_PAYMASTER_ADDRESS>',
    '# Richiesto solo se MAGMA_IS_SPONSORED=false (pagamento gas in USDt ERC-20):',
    '# MAGMA_PAYMASTER_TOKEN_ADDRESS=0x<USDT_ERC20_ADDRESS_ON_ARBITRUM_SEPOLIA>',
    '# MAGMA_SPONSORSHIP_POLICY_ID=<OPTIONAL_SPONSORSHIP_POLICY_ID>',
    '# MAGMA_TRANSFER_MAX_FEE=10000000',
    '',
  ].join('\n');

  fs.writeFileSync(targetPath, envContent, { encoding: 'utf8', mode: 0o600 });

  return {
    network: 'arbitrum-sepolia',
    targetPath,
    addresses: {
      deployer_gov: eoaAddresses[0],
      operator: eoaAddresses[1],
      staker: eoaAddresses[2],
      worker: eoaAddresses[3],
      client: eoaAddresses[4],
    },
    smartAddresses: {
      deployer_gov: smartAddresses[0],
      operator: smartAddresses[1],
      staker: smartAddresses[2],
      worker: smartAddresses[3],
      client: smartAddresses[4],
    },
  };
}

function parseNetworkArg(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--network' && argv[i + 1]) {
      return argv[i + 1].trim().toLowerCase();
    }
    if (argv[i].startsWith('--network=')) {
      return argv[i].slice('--network='.length).trim().toLowerCase();
    }
  }
  return 'sepolia';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    const network = parseNetworkArg();
    if (network === 'arbitrum-sepolia' || network === 'arb-sepolia') {
      const result = await generateArbitrumSepoliaEnvFile();
      console.log('==================================================================');
      console.log('  MAGMA TETHER WDK KEYGEN — ARBITRUM SEPOLIA ERC-4337 (ZERO-ETH)');
      console.log('==================================================================');
      console.log(`  File salvato (gitignored) : ${result.targetPath}`);
      console.log('  Seed phrase               : [SALVATA IN .env.arbitrum-sepolia — MAI STAMPATA]');
      console.log('');
      console.log('  Safe Smart Accounts ERC-4337 (0 ETH richiesti per gli utenti!):');
      console.log(`    [0] Smart Account Gov/Single : ${result.smartAddresses.deployer_gov}`);
      console.log(`    [1] Smart Account Operator   : ${result.smartAddresses.operator}`);
      console.log(`    [2] Smart Account Staker     : ${result.smartAddresses.staker}`);
      console.log(`    [3] Smart Account Worker     : ${result.smartAddresses.worker}`);
      console.log(`    [4] Smart Account Client     : ${result.smartAddresses.client}`);
      console.log('');
      console.log('  EOA Owner [0] (solo per deploy one-time dei contratti):');
      console.log(`    [0] Deployer EOA             : ${result.addresses.deployer_gov}`);
      console.log('');
      console.log('  Faucet Arbitrum Sepolia ETH (solo per il Deployer EOA [0]):');
      console.log('    - https://www.alchemy.com/faucets/arbitrum-sepolia');
      console.log('    - https://faucet.quicknode.com/arbitrum/sepolia');
      console.log('==================================================================');
    } else if (network === 'sepolia') {
      const result = await generateSepoliaEnvFile();
      console.log('==================================================================');
      console.log('  MAGMA TETHER WDK KEYGEN — WALLET BIP-39 GENERATO CON SUCCESSO');
      console.log('==================================================================');
      console.log(`  File salvato (gitignored) : ${result.targetPath}`);
      console.log('  Seed phrase               : [SALVATA IN .env.sepolia — MAI STAMPATA]');
      console.log('');
      console.log('  Indirizzi Pubblici EVM derivati (BIP-44 m/44\'/60\'/0\'/0/{i}):');
      console.log(`    [0] Deployer / Gov (Single-Account) : ${result.addresses.deployer_gov}`);
      console.log(`    [1] Operator                        : ${result.addresses.operator}`);
      console.log(`    [2] Staker                          : ${result.addresses.staker}`);
      console.log(`    [3] Worker                          : ${result.addresses.worker}`);
      console.log(`    [4] Client                          : ${result.addresses.client}`);
      console.log('');
      console.log('  Finanzia l\'indirizzo [0] con Sepolia ETH (gas gratuito):');
      console.log('    - https://cloud.google.com/application/web3/faucet/ethereum/sepolia');
      console.log('    - https://www.alchemy.com/faucets/ethereum-sepolia');
      console.log('    - https://sepolia-faucet.pk910.de/');
      console.log('==================================================================');
    } else {
      throw new Error(`Unsupported --network '${network}'. Supported: sepolia, arbitrum-sepolia`);
    }
  } catch (err) {
    console.error('[MAGMA-WDK-KEYGEN] Errore:', err?.message || String(err));
    process.exit(1);
  }
}
