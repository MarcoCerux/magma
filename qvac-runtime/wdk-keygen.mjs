/**
 * Magma Tether WDK Keygen CLI (BIP-39 Non-Custodial Wallet Generator for Sepolia)
 *
 * - Generates a fresh 12-word BIP-39 mnemonic via `@tetherto/wdk-wallet-evm`
 * - Writes `.env.sepolia` in the repository root (NEVER overwrites an existing `.env.sepolia`)
 * - Prints ONLY derived public EVM addresses & Sepolia faucet links to stdout
 * - NEVER prints the seed phrase or any private key to stdout/stderr
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveWdkAddresses, generateWdkMnemonic } from './wdk-wallet.mjs';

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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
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
  } catch (err) {
    console.error('[MAGMA-WDK-KEYGEN] Errore:', err?.message || String(err));
    process.exit(1);
  }
}
