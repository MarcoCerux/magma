/**
 * Magma Arbitrum Sepolia (L2 421614) Zero-ETH Gasless E2E Smoke Test
 * Dimostra una transazione reale eseguita da un Safe Smart Account ERC-4337 con 0.000000 ETH
 * tramite Tether WDK (@tetherto/wdk-wallet-evm-erc-4337) + Candide Paymaster V3.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JsonRpcProvider, formatEther } from 'ethers';
import { loadDotEnv, loadRuntimeAccounts } from './config-loader.mjs';
import { deriveGaslessSmartAddresses, wdkGaslessSendContractTx } from './wdk-gasless.mjs';
import { wdkCallContract } from './wdk-wallet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

loadDotEnv(path.join(ROOT, '.env.arbitrum-sepolia'));
const acc = loadRuntimeAccounts(process.env, { wdkEnabled: true, gaslessEnabled: true });
const smartAddrs = await deriveGaslessSmartAddresses(acc.WDK_SEED_PHRASE, acc.GASLESS_CONFIG, 1);
const smartAccount = smartAddrs[0];

const provider = new JsonRpcProvider(acc.RPC_URL);
const ethBalance = await provider.getBalance(smartAccount);
provider.destroy();

console.log('==================================================================');
console.log('  MAGMA ARBITRUM SEPOLIA — ZERO-ETH ERC-4337 GASLESS E2E TEST');
console.log('==================================================================');
console.log(`  Chain RPC        : ${acc.RPC_URL}`);
console.log(`  Safe Smart Acct  : ${smartAccount}`);
console.log(`  ETH Balance      : ${formatEther(ethBalance)} ETH (ZERO-ETH!)`);
console.log(`  MockUSDT         : ${acc.USDT_ADDR}`);
console.log(`  Escrow           : ${acc.ESCROW_ADDR}`);
console.log(`  Paymaster Mode   : ${acc.GASLESS_CONFIG.isSponsored ? 'sponsored' : 'usdt-erc20'}`);

const sendGasless = (to, abiSignature, args = []) =>
  wdkGaslessSendContractTx({
    seedPhrase: acc.WDK_SEED_PHRASE,
    gaslessConfig: acc.GASLESS_CONFIG,
    index: 0,
    to,
    abiSignature,
    args,
  });

const txMint = await sendGasless(acc.USDT_ADDR, 'mint(address,uint256)', [smartAccount, '100000000']);
console.log(`  [1/3] Gasless mint(100 mUSDt)   : ${txMint}`);

const txApprove = await sendGasless(acc.USDT_ADDR, 'approve(address,uint256)', [acc.ESCROW_ADDR, '10000000']);
console.log(`  [2/3] Gasless approve(10 mUSDt) : ${txApprove}`);

const txSub = await sendGasless(acc.ESCROW_ADDR, 'subscribe(uint256)', ['1']);
console.log(`  [3/3] Gasless subscribe(plan=1) : ${txSub}`);

const usdtBalRaw = await wdkCallContract({
  rpcUrl: acc.RPC_URL,
  to: acc.USDT_ADDR,
  abiSignature: 'balanceOf(address)(uint256)',
  args: [smartAccount],
});
const usdtBal = Number(Array.isArray(usdtBalRaw) ? usdtBalRaw[0] : usdtBalRaw);

console.log('------------------------------------------------------------------');
console.log(`  Safe Smart Account mUSDt Bal : ${(usdtBal / 1_000_000).toFixed(2)} mUSDt (expected 90.00 mUSDt after 10 mUSDt Pass!)`);
console.log(`  Arbiscan TX                  : ${acc.EXPLORER_URL || 'https://sepolia.arbiscan.io'}/tx/${txSub}`);
console.log(`  Blockscout TX                : https://arbitrum-sepolia.blockscout.com/tx/${txSub}`);
console.log('==================================================================');
