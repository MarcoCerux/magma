/**
 * Magma Sepolia E2E Smoke Test via Tether WDK (@tetherto/wdk-wallet-evm)
 * Esegue 1 ciclo completo non-custodial su Ethereum Sepolia:
 *   approve -> subscribe -> dispatchSubscriptionTask -> claimTask -> submitResult -> verifyAndSettleProRata
 * Stampa SOLO indirizzi pubblici, saldi e TX hash verificabili su Etherscan/Blockscout.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv, loadRuntimeAccounts } from './config-loader.mjs';
import { deriveWdkAddresses, wdkCallContract, wdkKeccak, wdkSendContractTx } from './wdk-wallet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

loadDotEnv(path.join(ROOT, '.env.sepolia'));
const acc = loadRuntimeAccounts(process.env, { wdkEnabled: true });
const addrs = await deriveWdkAddresses(acc.WDK_SEED_PHRASE, 5);
const signerAddr = addrs[0];

const rpcUrl = acc.RPC_URL;
const usdtAddr = acc.USDT_ADDR;
const escrowAddr = acc.ESCROW_ADDR;
const explorer = acc.EXPLORER_URL || 'https://sepolia.etherscan.io';

console.log('==================================================================');
console.log('  MAGMA SEPOLIA E2E SMOKE TEST (Tether WDK BIP-39 Non-Custodial)');
console.log('==================================================================');
console.log(`  RPC        : ${rpcUrl}`);
console.log(`  Signer [0] : ${signerAddr}`);
console.log(`  MockUSDT   : ${usdtAddr}`);
console.log(`  Escrow     : ${escrowAddr}`);

const send = (to, abiSignature, args = []) =>
  wdkSendContractTx({
    seedPhrase: acc.WDK_SEED_PHRASE,
    rpcUrl,
    index: 0,
    to,
    abiSignature,
    args,
  });

const finishTaskArgIdx = process.argv.indexOf('--finish-task');
const resumeTaskId = finishTaskArgIdx >= 0 ? Number(process.argv[finishTaskArgIdx + 1]) : null;

let taskId = resumeTaskId;
if (!taskId) {
  const txApprove = await send(usdtAddr, 'approve(address,uint256)', [escrowAddr, '10000000']);
  console.log(`  [1/6] approve(10 mUSDt)             : ${txApprove}`);

  const txSub = await send(escrowAddr, 'subscribe(uint256)', ['1']);
  console.log(`  [2/6] subscribe(plan=1)             : ${txSub}`);

  const nextTaskRaw = await wdkCallContract({
    rpcUrl,
    to: escrowAddr,
    abiSignature: 'nextTaskId()(uint256)',
  });
  taskId = Number(Array.isArray(nextTaskRaw) ? nextTaskRaw[0] : nextTaskRaw);
  const specHash = wdkKeccak(`magma:sepolia:e2e:${Date.now()}`);

  const txDispatch = await send(
    escrowAddr,
    'dispatchSubscriptionTask(uint256,bytes32,uint256,uint64)',
    ['1', specHash, '10000000', '3600']
  );
  console.log(`  [3/6] dispatchSubscriptionTask(#${taskId}) : ${txDispatch}`);
} else {
  console.log(`  [1..3/6] Resuming already-dispatched Sepolia Task #${taskId}`);
}

const txClaim = await send(escrowAddr, 'claimTask(uint256)', [String(taskId)]);
console.log(`  [4/6] claimTask(#${taskId})                : ${txClaim}`);

const resultHash = wdkKeccak(`magma:sepolia:result:${taskId}`);
const txSubmit = await send(escrowAddr, 'submitResult(uint256,bytes32)', [String(taskId), resultHash]);
console.log(`  [5/6] submitResult(#${taskId})             : ${txSubmit}`);

const txSettle = await send(escrowAddr, 'verifyAndSettleProRata(uint256,uint256)', [String(taskId), '1000000']);
console.log(`  [6/6] verifyAndSettleProRata(1 USDt): ${txSettle}`);

const vaultRaw = await wdkCallContract({
  rpcUrl,
  to: escrowAddr,
  abiSignature: 'workerVaultBalance(uint256,address)(uint256)',
  args: ['1', signerAddr],
});
const vaultMicro = Number(Array.isArray(vaultRaw) ? vaultRaw[0] : vaultRaw);

console.log('------------------------------------------------------------------');
console.log(`  Worker Vault Balance on Sepolia : ${(vaultMicro / 1_000_000).toFixed(2)} mUSDt (expected >= 0.80 mUSDt)`);
console.log(`  Etherscan Settle TX             : ${explorer}/tx/${txSettle}`);
console.log(`  Blockscout Settle TX            : https://eth-sepolia.blockscout.com/tx/${txSettle}`);
console.log('==================================================================');

if (vaultMicro < 800000) {
  throw new Error(`Expected workerVaultBalance >= 800000 micro-USDt, got ${vaultMicro}`);
}
