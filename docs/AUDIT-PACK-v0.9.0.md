# Magma Protocol — External Security Audit Pack (`v0.9.0-freemium-pool`)

> **Document Status:** Audit-Ready Freeze (`RM-08` / `KZ-023`)  
> **Target Protocol:** Magma Compute & Trust Layer (`magma.crypto`)  
> **License:** Apache-2.0  
> **Target Audience:** External Smart Contract Security Auditors (Trail of Bits, Spearbit, OpenZeppelin, Zellic, Cantina, Cyfrin)

---

## 1. Audit Scope & Commit Freeze

### 1.1 In-Scope Smart Contracts

| File | Total Lines | Effective SLOC | SHA-256 Digest | Notes |
| :--- | :---: | :---: | :--- | :--- |
| `contracts/MagmaComputeEscrow.sol` | `1,560` | `~1,197` | `BD3F6AD0957E0773B7D7C170A7BAA408DFE7F25FA673B5BA641AF14DAC54B5A8` | **Sole in-scope production contract.** Zero external library imports; self-contained settlement, staking, slashing, subscription expiry buckets, bounty vault, and per-network freemium pool. |

### 1.2 Out-of-Scope Files & Subsystems

| Path | Classification | Reason |
| :--- | :--- | :--- |
| `contracts/MockUSDT.sol` | Testnet / Devnet Mock | Permissionless `mint()` ERC-20 mock (6 decimals) used only on Anvil / Sepolia testnets. Mainnet uses official Tether USDt. |
| `contracts/test/MagmaComputeEscrow.t.sol` | Test Suite | Foundry unit & fuzz test harness (20 tests, including `NonStandardUSDT` void-return mock). |
| `contracts/script/SetupLocalMagma.s.sol` | Local Devnet Script | Anvil-only deterministic bootstrap script. |
| `contracts/script/DeployTestnetMagma.s.sol` | Testnet Deploy Script | Sepolia/Arbitrum Sepolia deployment script (`vm.envUint("DEPLOYER_PK")`, zero hardcoded keys). |
| `crates/`, `qvac-runtime/`, `apps/`, `plugins/` | Off-Chain Stack | Rust P2P / QVAC worker runtime, Node WDK/ERC-4337 bridge, web console, and MCP tooling (audited separately from on-chain EVM logic). |

### 1.3 Compiler, Build Profile & Bytecode Footprint

Configuration in `foundry.toml`:

```toml
[profile.default]
src = "contracts"
test = "contracts/test"
out = "out"
libs = ["lib"]
solc_version = "0.8.24"
optimizer = true
optimizer_runs = 1
via_ir = true
```

| Metric | Value | EVM Limit | Headroom |
| :--- | :---: | :---: | :---: |
| **Compiler** | `solc 0.8.24` (`via_ir = true`, `optimizer_runs = 1`) | — | 0 compiler warnings |
| **Runtime Bytecode Size** | `23,893 B` | `24,576 B` (EIP-170) | `+683 B` |
| **Initcode Size** | `24,214 B` | `49,152 B` (EIP-3860) | `+24,938 B` |
| **Baseline Git Reference** | `af100dcd1a7a6eaba21586cb2188f128f1faa405` + `v0.9.0-freemium-pool` freeze | — | Verify against SHA-256 above |

---

## 2. Protocol Architecture & Trust Assumptions

`MagmaComputeEscrow` is a singleton, non-upgradeable EVM escrow and delegated-collateral settlement contract denominated exclusively in **USDt (ERC-20, 6 decimals)**. It coordinates decentralized AI compute across independent **Trust Networks** backed by operator first-loss collateral (`selfBond`) and external delegated USDt stakers (`delegatedStake`).

### 2.1 Roles & Privilege Matrix

| Role | Scope | Authorized Actions | Explicit Constraints (What They CANNOT Do) |
| :--- | :--- | :--- | :--- |
| **`governance`** | Global protocol | `proposeGovernance`, `setMinBreakageInterval`, `setGlobalMinFreeSettlementInterval`, `configureBountyPolicy`, `slashForFraud`, `withdrawProtocolFees`. | **Cannot** withdraw user deposits, `selfBond`, `delegatedStake`, `subscriptionPool`, `workerVaultBalance`, `freeTierPool`, or `bountyVaultBalance`; **cannot** change `usdt` or `protocolTreasury`; **cannot** unilaterally transfer governance without recipient calling `acceptGovernance()`. |
| **`pendingGovernance`** | Global protocol | `acceptGovernance` (step 2 of 2-step transfer). | Holds zero privileges until `acceptGovernance()` succeeds. |
| **`protocolTreasury`** | Immutable address | Passive recipient of `withdrawProtocolFees()` (`3.00%` protocol fee). | Cannot call any privileged function unless separately assigned as `governance`. |
| **`bountyPolicy.dispatcher`** | Global bounty vault | `dispatchBountyTask`, `cancelOpenTask` (for `EcosystemBounty` tasks). | Bounded by `dailyCap`, `minNetworkStake`, `autoTaperVolumeLimit`, and global 2:1 collateral cap. Cannot withdraw `bountyVaultBalance` to an EOA. |
| **`operator`** (`networks[id].operator`) | Single `networkId` | `addSelfBond`, `setWorkerApproval`, `createSubscriptionPlan`, `setSubscriptionPlanActive`, `dispatchSubscriptionTask`, `cancelOpenTask` (for `SubscriptionPool` tasks), `verifyAndSettle`, `verifyAndSettleProRata`, `settleEpochBreakage`, `configureFreeTier`, `settleFreeTierPool`, `claimOperatorRewards`. | **Cannot** liquidate unexpired subscription buckets (`expiredSubscriptionPool`); **cannot** set `activeBps > 10%`, `breakageBps > 25%`, or reduce effective worker share below `50%`; **cannot** drain `freeTierPool` faster than `max(cfg.minSettlementInterval, globalMinFreeSettlementInterval)`; **cannot** withdraw `selfBond` or touch another network's funds; **cannot** settle a task not yet `Submitted` by its assigned `worker`. |
| **`staker`** | Single `networkId` | `delegateStake`, `requestUnbonding`, `withdrawUnbonded`, `claimStakerRewards`. | Cannot delegate beyond operator's `>= 15%` self-bond ratio (`MIN_SELF_BOND_RATIO_BPS = 1500`); cannot unbond or withdraw if remaining active collateral breaches `2:1` coverage of `activeEscrowVolume + subscriptionPool`; remains slashable during the 7-day `UNBONDING_PERIOD`. |
| **`worker`** | Per task / network | `claimTask`, `submitResult`, `setWorkerAutoStake`, `redeemWorkerEarnings`, `restakeWorkerEarnings`. | Must be vetted (`approvedWorkers[networkId][worker]`) on `Verified` and `Privacy` networks; cannot submit unsolicited work or submit after `deadline`; expired leases pay `0` and increment `abandonedTasks`. |
| **`client`** | Direct / Subscription | `createTask`, `cancelOpenTask` (while `Open`), `subscribe`, `topUpSubscription`. | Subject to global `2:1` collateral solvency cap on all deposits (`createTask`, `subscribe`, `topUpSubscription`). |

### 2.2 ERC-20 Token Assumptions (Tether Mainnet USDt)

1. **Non-Standard Return Values Supported:** `_safeTransfer` and `_safeTransferFrom` use low-level `call(abi.encodeWithSelector(...))` and accept both empty returndata (`returndata.length == 0`, matching Tether Mainnet USDt `0xdAC17F958D2ee523a2206206994597C13D831ec7`) and standard ABI-encoded `bool == true` (`returndata.length >= 32 && abi.decode(returndata, (bool))`). Tested explicitly via `NonStandardUSDT`.
2. **Decimals:** Designed for 6-decimal USDt (`1 USDt = 1_000_000` base units).
3. **Blacklist Resilience (Pull Pattern):** Neither `settleEpochBreakage` nor `settleFreeTierPool` executes external ERC-20 transfers inside loops. All worker rewards are credited internally to `workerVaultBalance` (or auto-staked), so a single Tether-blacklisted worker address **cannot** DoS settlement for other participants.
4. **Unsupported Token Classes:** Fee-on-transfer, rebasing, ERC-777 callback hooks (though protected by `nonReentrant`), and deflationary tokens are **out of scope** and unsupported. The immutable `usdt` token is assumed to credit the exact `amount` transferred.

---

## 3. Formal Invariant Matrix (`INV-01` .. `INV-10`)

| ID | Formal Invariant | State Variables / Functions Enforcing It | Verification Coverage (`MagmaComputeEscrow.t.sol`) |
| :--- | :--- | :--- | :--- |
| **`INV-01`** | **Global 2:1 Collateral Solvency Cap:** For every active `networkId`, `net.subscriptionPool + net.activeEscrowVolume <= ((net.selfBond + net.delegatedStake) * 5000) / 10000` on every new liability or collateral exit. | `subscribe`, `topUpSubscription`, `_createTaskInternal`, `requestUnbonding` (checked against non-unbonding active stake), `withdrawUnbonded`. | `test_SubscribeRevertsWhenExceeding2to1CollateralCap`, `test_TopUpRevertsWhenExceeding2to1CollateralCap`, `test_UnbondingRevertsIfBreachingActiveSubscriptionCollateral`, `testFuzz_GlobalSolvencyAndBucketConservationInvariant`, `testFuzz_FreeTierConservationAnd2to1SolvencyInvariant` |
| **`INV-02`** | **Subscription Bucket Conservation:** For every `networkId`, `sum_{e >= head}(epochSubscriptionPool[networkId][e]) == net.subscriptionPool` and `expiredSubscriptionPool(networkId) + unexpiredSubscriptionPool(networkId) == net.subscriptionPool`. | `subscribe`, `topUpSubscription`, `dispatchSubscriptionTask`, `cancelOpenTask`, `_verifyAndSettleInternal` (pro-rata refund), `settleEpochBreakage`, `slashForFraud` (compensation bucket floored at `now + 30 days`), `_creditEpochBucket`, `_debitEpochBucketsFifo`, `_debitExpiredBuckets`, `_pruneEmptyHeadEpochs`. | `test_BreakageRevertsBeforeSubscriptionExpiry`, `test_BreakageSettlesOnlyExpiredBucketProtectingActiveSubscriber`, `testFuzz_GlobalSolvencyAndBucketConservationInvariant`, `testFuzz_FreeTierConservationAnd2to1SolvencyInvariant` |
| **`INV-03`** | **Unexpired Subscriber Protection:** `settleEpochBreakage` can NEVER debit funds from any bucket where `block.timestamp < uint256(expiryEpoch) * SUBSCRIPTION_EPOCH_SECS`, regardless of `minBreakageInterval`. | `settleEpochBreakage`, `expiredSubscriptionPool`, `_debitExpiredBuckets`, `_expiryEpochFor` (ceiling division guarantees `expiryEpoch * 1 days >= expiresAt`). | `test_BreakageRevertsBeforeSubscriptionExpiry`, `test_BreakageSettlesOnlyExpiredBucketProtectingActiveSubscriber`, `testFuzz_GlobalSolvencyAndBucketConservationInvariant` |
| **`INV-04`** | **Operator Skin-in-the-Game (`>= 15%` Self-Bond Ratio):** External delegation (direct, restaked, or auto-staked) cannot dilute operator self-bond below `15%`: `net.selfBond * 10000 >= (net.selfBond + net.delegatedStake + amount) * 1500`. | `delegateStake`, `restakeWorkerEarnings`, `_creditWorkerOrAutoStake`, `_delegateInternal`. | `setUp`, `testProRataSubscriptionRestakeAndEpochBreakage`, `testWorkerAutoStakeFlywheel`, `test_SettleFreeTierPool_70Compute_30Conversion_AndAutoStake` |
| **`INV-05`** | **First-Loss Slashing Cascade:** On `slashForFraud`, damage is deducted from `net.selfBond` FIRST up to `min(slashRequired, net.selfBond)`; `net.delegatedStake` is slashed ONLY for the residual `slashRequired - selfBondSlashed`. Shares in unbonding remain slashable because valuation happens at `withdrawUnbonded`. | `slashForFraud`, `withdrawUnbonded`. | `testFirstLossSlashingCascade` |
| **`INV-06`** | **Strict Freemium Pool Bounds & Worker Floor:** `activeBps <= 1000` (10%), `breakageBps <= 2500` (25%), effective commercial worker payout `>= 50%` of gross (`workerBps * (9700 - activeBps) / 9700 >= 5000`), `minSettlementInterval >= globalMinFreeSettlementInterval`, and `EcosystemBounty` tasks NEVER fund `freeTierPool`. | `configureFreeTier`, `setGlobalMinFreeSettlementInterval`, `_verifyAndSettleInternal`, `settleEpochBreakage`. | `test_FreeTierDefaultZeroPreservesExact80_9_8_3Split`, `test_FreeTierFundingFromCommercialAndBreakageExcludesBounty`, `test_FreeTierConfigBoundsAndEffectiveWorkerFloor` |
| **`INV-07`** | **Freemium Pool Isolation & Zero-Dust Payout Conservation:** `settleFreeTierPool` can debit ONLY `amount <= freeTierPool[networkId]` (CEI before crediting), distributes exact `amount` across recipients (`0`-wei loss via `lastNonZeroIdx`), enforces `epochProofRoot != 0`, `len <= 100`, `worker != address(0)`, and never mutates `subscriptionPool`, `activeEscrowVolume`, `selfBond`, `delegatedStake`, or `bountyVaultBalance`. | `fundFreeTierPool`, `settleFreeTierPool`, `_sumWeightsAndValidate`, `_distributeWithWeight`. | `test_SettleFreeTierPool_70Compute_30Conversion_AndAutoStake`, `test_SettleFreeTierPool_Guards_Interval_Cap_ZeroProof_SolvencyIsolation`, `testFuzz_FreeTierConservationAnd2to1SolvencyInvariant` |
| **`INV-08`** | **Global Token Balance Conservation:** `usdt.balanceOf(address(escrow))` is ALWAYS `>=` the sum of all internal liabilities and balances (`totalNetworkStake + operatorRewards + pendingStakerRewards + protocolAccruedFees + bountyVaultBalance + subscriptionPool + activeEscrowVolume + freeTierPool + sum(workerVaultBalance)`), with at most `<= 1 wei` rounding dust per `_distributeStakerYield` share accumulation. | All state-changing accounting functions. | `test_NonStandardTetherMainnetUSDT_SafeTransfer`, `testFuzz_FreeTierConservationAnd2to1SolvencyInvariant` |
| **`INV-09`** | **Kaizen Task Atomicity & No Double-Settlement:** Each `taskId` transitions monotonically (`Open -> Claimed -> Submitted -> Settled / Slashed`, or `Open -> Cancelled`, or `Claimed (expired) -> Open`). Only the assigned `t.worker` may submit before `t.deadline`; only `net.operator` may settle a `Submitted` task once; `Settled`/`Slashed`/`Cancelled` tasks cannot be re-settled or re-cancelled. | `createTask`, `dispatchSubscriptionTask`, `dispatchBountyTask`, `cancelOpenTask`, `claimTask`, `submitResult`, `reclaimExpiredTask`, `verifyAndSettle`, `verifyAndSettleProRata`, `slashForFraud`. | `testEndToEndSubscription10UsdtSplit`, `testExpiredLeasePaysZeroAndReopens`, `testFirstLossSlashingCascade`, `testProRataSubscriptionRestakeAndEpochBreakage` |
| **`INV-10`** | **Reentrancy Lock & 2-Step Governance Integrity:** Every external function performing ERC-20 transfers or multi-step balance mutations is guarded by `nonReentrant` (`_locked` `1 -> 2 -> 1`). Governance transfer strictly requires `proposeGovernance(newGov != 0)` by current `governance` followed by `acceptGovernance()` by `pendingGovernance`. | `nonReentrant` (`_lock`/`_unlock`), `proposeGovernance`, `acceptGovernance`, `onlyGovernance`. | `test_BreakageIntervalGuard_And_TwoStepGovernance` |

---

## 4. State Machines & Fund Flow Accounting

### 4.1 Kaizen Atomic Task State Machine (`TaskStatus`)

```text
                       cancelOpenTask()
            ┌──────────────────────────────────────► [5: Cancelled]
            │                                        (refunds requester /
            │                                         bountyVault / subPool)
            │
  createTask / dispatchSubscriptionTask / dispatchBountyTask
            │
            ▼
       [0: Open] ◄────── reclaimExpiredTask() ──────┐
            │              (now > deadline;         │
            │               worker gets 0;          │
            │               abandonedTasks++)       │
            │ claimTask()                           │
            ▼                                       │
      [1: Claimed] ─────────────────────────────────┘
            │
            │ submitResult() (msg.sender == worker && now <= deadline)
            ▼
     [2: Submitted] ─────── slashForFraud() ───────► [4: Slashed]
            │              (escrow refund +         ▲ (first-loss selfBond,
            │               extraPenalty slash)     │  then delegatedStake)
            │                                       │
            │ verifyAndSettle() /                   │ slashForFraud()
            │ verifyAndSettleProRata()              │ (reward + extraPenalty)
            ▼                                       │
      [3: Settled] ─────────────────────────────────┘
       (splits reward: Worker / Operator / Staker / Protocol [/ FreeTierPool])
```

### 4.2 Subscription Expiry Buckets (`SUBSCRIPTION_EPOCH_SECS = 1 days`)

- **Bucket Assignment:** `expiryEpoch = ceil(expiresAt / 1 days) = (uint256(expiresAt) + 86400 - 1) / 86400`. Because ceiling division guarantees `expiryEpoch * 86400 >= expiresAt`, no subscription fund can ever become breakage-eligible even 1 second before `expiresAt`.
- **Sorted Active Queue with O(1) Amortized Pruning:** `_networkExpiryEpochs[networkId]` stores active `expiryEpoch` keys in strictly ascending order across slice `[_epochHeadIndex[networkId] .. len - 1]`. Common-case appends (chronologically newer subscriptions) execute in O(1); out-of-order shorter billing periods or pro-rata refunds perform bounded insertion within the active slice (at most ~365 daily buckets). `_pruneEmptyHeadEpochs` advances `_epochHeadIndex` and clears `_epochEnqueued[networkId][ep]` whenever a leading bucket reaches `0`.
- **FIFO Debit & Conservative Refund:** `dispatchSubscriptionTask` debits buckets FIFO from `_epochHeadIndex` and records the latest touched bucket in `_taskReturnEpoch[taskId]`. Any unused pro-rata escrow (`verifyAndSettleProRata`) or cancelled task (`cancelOpenTask`) returns to `_taskReturnEpoch[taskId]`, ensuring newer subscriber funds are never aged backward into an expired bucket. Fraud slashing compensation for `SubscriptionPool` tasks is credited to `max(_taskReturnEpoch[taskId], _expiryEpochFor(now + 30 days))`.

### 4.3 Per-Network Freemium Pool (`FreeTierConfig` & `settleFreeTierPool`)

- **Single-Slot Packed Storage (`176 / 256` bits):**
  ```solidity
  struct FreeTierConfig {
      uint16 activeBps;             // 0..1000 (0%..10% of commercial task volume)
      uint16 breakageBps;           // 0..2500 (0%..25% of expired subscription breakage)
      uint64 minSettlementInterval; // Per-network anti-drain interval (>= global floor)
      uint64 lastSettledAt;         // Last settlement timestamp
  }
  ```
- **Revenue Carving (Commercial + Expired Breakage Only):**
  - Default `(0, 0)` preserves exact pre-`v0.9.0` splits (`80 / 9 / 8 / 3` on tasks, `40 / 30 / 27 / 3` on breakage).
  - When `activeBps > 0` on a non-bounty task (`DirectClient` or `SubscriptionPool`): `protocolFee` stays fixed at `3.00%`, `freeTierAlloc = settledReward * activeBps / 10000` enters `freeTierPool[networkId]`, and `settledReward - protocolFee - freeTierAlloc` is split proportionally across `workerBps : operatorBps : stakerBps` (base `9700`). Integer division dust (`<= 2 wei`) accrues to `protocolFee`.
  - When `breakageBps > 0` in `settleEpochBreakage`: `protocolFee` stays fixed at `3.00%`, `freeTierAlloc = breakageAmount * breakageBps / 10000` enters `freeTierPool[networkId]`, and the remainder is split `40 : 30 : 27` (base `9700`).
- **Settlement (`settleFreeTierPool`):**
  - Splits `amount` into `70%` verified Free-Tier compute (`computeWorkers`) and `30%` Pro conversion attribution bonus (`conversionWorkers`). If `conversionWeights` sums to `0`, `100%` redirects to `computeWorkers` (and vice versa; if both sum to `0`, reverts with `NoEligibleWorkers()`).
  - Enforces `MAX_SETTLEMENT_WORKERS = 100` per array, `epochProofRoot != bytes32(0)`, `worker != address(0)` for any positive weight, CEI deduction before distribution, and pull crediting via `_creditWorkerOrAutoStake` (enabling 8 GB Free-Tier laptops to compound into delegated USDt stake automatically).

---

## 5. Threat Model & Known Trade-offs / Accepted Risks

Auditors should review the following explicit design boundaries and trust trade-offs:

1. **Operator Honesty on Off-Chain CU Metering & `epochProofRoot`:**
   - The Trust Network `operator` invokes `verifyAndSettleProRata`, `settleEpochBreakage`, and `settleFreeTierPool` based on off-chain QVAC/P2P execution telemetry.
   - **Mitigations in place:** `epochProofRoot` creates a public cryptographic commitment for off-chain auditability; `operator` holds `>= 15%` first-loss `selfBond` slashable by `governance` via `slashForFraud`; wash-trading commercial volume to inflate `freeTierPool` is strictly NPV-negative (operator pays `3%` fixed protocol fee to capture at most `10%` pool); `settleEpochBreakage` cannot touch unexpired subscriber buckets.
   - **Planned post-audit hardening (`v1.0+`):** Optimistic dispute/challenge window or ZK/TEE receipt verification for permissionless slashing.
2. **Governance Decentralization (Testnet EOA vs Mainnet Multisig + Timelock):**
   - On testnets (`DeployTestnetMagma.s.sol`), `governance` starts as a single deployer EOA for rapid iteration.
   - **Mandatory Mainnet Gate:** Before L2 Mainnet launch, `governance` MUST be transferred via `proposeGovernance` + `acceptGovernance` to a Gnosis Safe multisig behind a Timelock controller.
3. **Staker Share Dust (`accRewardPerShare` Rounding):**
   - `_distributeStakerYield` accumulates `(delegatedYield * 1e18) / activeDelegatedShares`. Integer division truncation can leave `<= 1 wei` of unclaimable dust per distribution in the contract (strictly over-collateralized; never under-collateralized).
   - **First-Staker Precision Check:** Auditors should verify share inflation / donation edge cases in `_delegateInternal` (note: direct ERC-20 transfers to the escrow contract do **not** alter `net.delegatedStake`, because accounting uses internal state variables rather than `usdt.balanceOf(address(this))`).
4. **EIP-170 Bytecode Margin (`23,893 / 24,576 B`, `+683 B` Headroom):**
   - `foundry.toml` uses `optimizer_runs = 1` with `via_ir = true` to stay cleanly below the `24,576 B` EIP-170 runtime limit while keeping the entire protocol in a single non-upgradeable contract and preserving `networks(uint256)`'s 20-field ABI.
   - **Post-audit roadmap:** If `v1.0+` introduces major new modules (e.g., on-chain dispute games or Merkle claim contracts), `FreeTierPool` or `BountyVault` should be extracted into a satellite contract.
5. **Single-Wallet Testnet Support (`worker == operator`):**
   - `settleFreeTierPool` intentionally does **not** revert when a recipient equals `net.operator` so single-wallet testnet deployments work cleanly; production monitoring flags self-attribution via off-chain verification of `epochProofRoot`.
6. **Slashing Below Active Capacity:**
   - If a severe `slashForFraud` event wipes out `selfBond` and part of `delegatedStake`, `net.subscriptionPool + net.activeEscrowVolume` can temporarily exceed `maxEscrowCapacity(networkId)`. In that state, new liabilities (`subscribe`, `topUpSubscription`, `createTask`) and new unbondings are automatically halted until collateral is replenished or liabilities wind down. Note that `dispatchSubscriptionTask` keeps `subscriptionPool + activeEscrowVolume` constant, so it would also pause until solvency is restored unless collateral is topped up. Auditors should confirm whether this fail-closed behavior during insolvency is desirable vs allowing existing subscriptions to settle while under-collateralized.

---

## 6. Exact ABI & Function Selector Surface

### 6.1 External State-Changing Functions (`36`)

| Function Signature | 4-Byte Selector | Access Control | Reentrancy Guard |
| :--- | :---: | :--- | :---: |
| `acceptGovernance()` | `0x238efcbc` | `pendingGovernance` | — |
| `addSelfBond(uint256,uint256)` | `0x7cfd5606` | `onlyOperator` | `nonReentrant` |
| `cancelOpenTask(uint256)` | `0x4dbce98b` | Requester / Operator / Dispatcher / Gov | `nonReentrant` |
| `claimOperatorRewards(uint256)` | `0x6784757e` | `onlyOperator` | `nonReentrant` |
| `claimStakerRewards(uint256)` | `0xd2de18a0` | Any staker | `nonReentrant` |
| `claimTask(uint256)` | `0x8dd33495` | Open or vetted worker | `nonReentrant` |
| `configureBountyPolicy(uint256,uint256,uint256,address)` | `0xf6986159` | `onlyGovernance` | — |
| `configureFreeTier(uint256,uint16,uint16,uint64)` | `0x599870f3` | `onlyOperator` | — |
| `createSubscriptionPlan(uint256,string,uint256,uint64,uint64,uint256,uint16,uint64,uint8)` | `0x64b70961` | `onlyOperator` | — |
| `createTask(uint256,bytes32,uint256,uint64)` | `0x561dd479` | Any client | `nonReentrant` |
| `delegateStake(uint256,uint256)` | `0x75abe7ff` | Any staker | `nonReentrant` |
| `dispatchBountyTask(uint256,bytes32,uint256,uint64)` | `0x3538d5a6` | `bountyPolicy.dispatcher` | `nonReentrant` |
| `dispatchSubscriptionTask(uint256,bytes32,uint256,uint64)` | `0xeb6031b1` | `onlyOperator` | `nonReentrant` |
| `fundBountyVault(uint256)` | `0x86525df3` | Permissionless | `nonReentrant` |
| `fundFreeTierPool(uint256,uint256)` | `0x6cd5db42` | Permissionless | `nonReentrant` |
| `proposeGovernance(address)` | `0xc373a08e` | `onlyGovernance` | — |
| `reclaimExpiredTask(uint256)` | `0x494a40a0` | Permissionless (keeper) | `nonReentrant` |
| `redeemWorkerEarnings(uint256)` | `0x557ac535` | Any worker | `nonReentrant` |
| `registerTrustNetwork(string,uint8,uint16,uint16,uint16,uint256)` | `0xb778226a` | Permissionless | `nonReentrant` |
| `requestUnbonding(uint256,uint256)` | `0x18fb7dd2` | Any staker | `nonReentrant` |
| `restakeWorkerEarnings(uint256,uint256)` | `0x345bc5b9` | Any worker | `nonReentrant` |
| `setGlobalMinFreeSettlementInterval(uint64)` | `0x1ba6924a` | `onlyGovernance` | — |
| `setMinBreakageInterval(uint64)` | `0xce6f7623` | `onlyGovernance` | — |
| `setSubscriptionPlanActive(uint256,bool)` | `0x66024160` | Plan network operator | — |
| `settleEpochBreakage(uint256,uint256,address[],uint256[])` | `0xa9e9f64c` | `onlyOperator` | `nonReentrant` |
| `settleFreeTierPool(uint256,uint256,address[],uint256[],address[],uint256[],bytes32)` | `0xb347f829` | `onlyOperator` | `nonReentrant` |
| `setWorkerApproval(uint256,address,bool)` | `0x53707f46` | `onlyOperator` | — |
| `setWorkerAutoStake(uint256,bool)` | `0xb7437c7b` | Any worker | — |
| `slashForFraud(uint256,uint256)` | `0x071cf04f` | `onlyGovernance` | `nonReentrant` |
| `submitResult(uint256,bytes32)` | `0xd2ee66cf` | Assigned `t.worker` | `nonReentrant` |
| `subscribe(uint256)` | `0x0f574ba7` | Any client | `nonReentrant` |
| `topUpSubscription(uint256,uint64)` | `0x193f3569` | `sub.subscriber` | `nonReentrant` |
| `verifyAndSettle(uint256)` | `0x0c039315` | `net.operator` | `nonReentrant` |
| `verifyAndSettleProRata(uint256,uint256)` | `0xf2d67dfb` | `net.operator` | `nonReentrant` |
| `withdrawProtocolFees()` | `0x8795cccb` | `onlyGovernance` | `nonReentrant` |
| `withdrawUnbonded(uint256,uint256)` | `0x6214b2b2` | Request owner | `nonReentrant` |

### 6.2 Key View & Getter Functions (`46` total)

| Function Signature | 4-Byte Selector | Description |
| :--- | :---: | :--- |
| `networks(uint256)` | `0x8bb0a17c` | Backward-compatible **20-output** `TrustNetwork` struct getter. |
| `totalNetworkStake(uint256)` | `0xd526d6b5` | Returns `selfBond + delegatedStake`. |
| `maxEscrowCapacity(uint256)` | `0xc5de2870` | Returns `(totalNetworkStake * 5000) / 10000` (2:1 collateral cap). |
| `pendingStakerRewards(uint256,address)` | `0xf77339c9` | Claimable real-yield USDt for a staker on `networkId`. |
| `epochSubscriptionPool(uint256,uint64)` | `0x7f6bdeb0` | Remaining USDt in daily expiry bucket `expiryEpoch`. |
| `expiredSubscriptionPool(uint256)` | `0xe7f7d9f1` | Strict upper bound of `subscriptionPool` eligible for `settleEpochBreakage`. |
| `unexpiredSubscriptionPool(uint256)` | `0x4ca01fb5` | Active subscriber USDt protected from breakage liquidation. |
| `freeTierConfig(uint256)` | `0xdedb8a27` | Packed `(activeBps, breakageBps, minSettlementInterval, lastSettledAt)`. |
| `freeTierPool(uint256)` | `0x4e5364d8` | Isolated per-network Freemium Pool USDt balance. |
| `workerVaultBalance(uint256,address)` | `0xb76383ea` | Pull-redeemable USDt balance for a worker on `networkId`. |
| `workerAutoStake(uint256,address)` | `0x5562b3d2` | Whether worker earnings auto-compound into delegated USDt stake. |
| `tasks(uint256)` | `0x8d977672` | `Task` struct getter. |
| `subscriptionPlans(uint256)` | `0x284c7f35` | `SubscriptionPlan` struct getter. |
| `subscriptions(uint256)` | `0x2d5bbf60` | `UserSubscription` struct getter. |
| `stakers(uint256,address)` | `0x5e225621` | `StakerPosition` `(shares, rewardDebt, pendingRewards)`. |
| `unbondingRequests(uint256,address,uint256)` | `0x7c92bc0a` | `UnbondingRequest` `(shares, unlockTime, claimed)`. |
| `usdt()` / `governance()` / `pendingGovernance()` / `protocolTreasury()` | `0x2f48ab7d` / `0x5aa6e675` / `0xf39c38a0` / `0x803db96d` | Core immutable/governance addresses. |

*Additional public constants & counters:* `ACC_PRECISION()` (`0x32fcd966`), `BPS_DENOMINATOR()` (`0xe1a45218`), `PROTOCOL_BPS()` (`0xc1e7af35`), `BREAKAGE_WORKER_BONUS_BPS()` (`0x794705a4`), `BREAKAGE_STAKER_BOOST_BPS()` (`0xb02d0f71`), `BREAKAGE_OPERATOR_STABILITY_BPS()` (`0x9cf5fd04`), `MIN_SELF_BOND_RATIO_BPS()` (`0x73ae89d5`), `MAX_ACTIVE_CAPACITY_BPS()` (`0xc17cc450`), `UNBONDING_PERIOD()` (`0xd9a912ec`), `SUBSCRIPTION_EPOCH_SECS()` (`0xf87ab597`), `MAX_FREE_TIER_ACTIVE_BPS()` (`0xdc6b1b33`), `MAX_FREE_TIER_BREAKAGE_BPS()` (`0x62bcc318`), `FREE_TIER_COMPUTE_SHARE_BPS()` (`0x47875b4e`), `MAX_SETTLEMENT_WORKERS()` (`0x5eeb4880`), `minBreakageInterval()` (`0xd3496785`), `globalMinFreeSettlementInterval()` (`0x16e85858`), `lastBreakageAt(uint256)` (`0x8fa03236`), `bountyPolicy()` (`0x3b36b589`), `bountyVaultBalance()` (`0xcc8d993b`), `protocolAccruedFees()` (`0x3a14acec`), `approvedWorkers(uint256,address)` (`0x5cab1138`), `workerStats(address)` (`0xe48a3a60`), `nextNetworkId()` (`0xec252988`), `nextTaskId()` (`0xfdc3d8d7`), `nextPlanId()` (`0x5f8d26b2`), `nextSubscriptionId()` (`0xda58935f`).

### 6.3 Custom Errors (`18`)

`ArrayMismatch()`, `BreakageIntervalNotElapsed()`, `EmptyEpochProofRoot()`, `FreeSettlementIntervalNotElapsed()`, `IntervalBelowGlobalMinimum()`, `InvalidAmount()`, `InvalidConfig()`, `InvalidFreeTierAmount()`, `InvalidFreeTierBps()`, `InvalidState()`, `NetworkInactive()`, `NoEligibleWorkers()`, `Reentrancy()`, `TooManyWorkers()`, `TransferFailed()`, `Unauthorized()`, `WorkerShareTooLow()`, `ZeroWorker()`.

### 6.4 Events (`32`)

- **Governance & Parameters:** `GovernanceProposed`, `GovernanceTransferred`, `MinBreakageIntervalUpdated`, `GlobalMinFreeSettlementIntervalUpdated`
- **Trust Networks & Staking:** `TrustNetworkRegistered`, `SelfBondAdded`, `WorkerApprovalUpdated`, `StakeDelegated`, `UnbondingRequested`, `UnbondingWithdrawn`, `StakerRewardsClaimed`, `OperatorRewardsClaimed`
- **Kaizen Tasks & Slashing:** `TaskCreated`, `TaskClaimed`, `TaskExpired`, `TaskSubmitted`, `TaskSettled`, `TaskCancelled`, `NetworkSlashed`
- **Ecosystem Bounty Vault:** `BountyFunded`, `BountyPolicyUpdated`
- **Subscriptions & Breakage:** `SubscriptionPlanCreated`, `SubscriptionPlanStatusUpdated`, `SubscriptionPurchased`, `SubscriptionToppedUp`, `EpochBreakageSettled`
- **Worker Vault & Auto-Stake:** `WorkerAutoStakeUpdated`, `WorkerEarningsCredited`, `WorkerEarningsRedeemed`, `WorkerEarningsRestaked`
- **Freemium Pool (`v0.9.0`):** `FreeTierConfigured`, `FreeTierPoolFunded`, `FreeTierPoolSettled`

---

## 7. Reproducible Verification & Fuzzing Commands

### 7.1 Build, Bytecode Size Check & Unit/Fuzz Suite (Foundry)

```bash
# 1. Verify exact source file integrity
sha256sum contracts/MagmaComputeEscrow.sol
# Expected: bd3f6ad0957e0773b7d7c170a7baa408dfe7f25fa673b5ba641af14dac54b5a8

# 2. Compile and verify EIP-170 runtime bytecode size (< 24,576 B)
forge build --sizes
# Expected MagmaComputeEscrow: Runtime 23,893 B (+683 B margin), Initcode 24,214 B

# 3. Run full 20-test suite (18 unit/integration + 2 fuzz tests @ default 256 runs)
forge test -vv

# 4. Run high-iteration fuzz campaign (10,000 runs per fuzz test)
forge test --match-test "testFuzz_" --fuzz-runs 10000 -vv

# 5. Inspect 20-field backward-compatible networks(uint256) ABI
forge inspect MagmaComputeEscrow abi | jq '.[] | select(.name=="networks") | .outputs | length'
# Expected: 20
```

### 7.2 Static Analysis & Auditor Checklist (Slither / Aderyn)

```bash
# Slither static analysis (targeting in-scope contract only)
slither contracts/MagmaComputeEscrow.sol --solc-remaps "" --exclude-dependencies

# Aderyn Rust static analyzer
aderyn . --src contracts/MagmaComputeEscrow.sol
```

**Suggested Focus Areas for External Auditors:**
1. **Bucket Queue Integrity:** Out-of-order `expiryEpoch` insertion, re-insertion of previously pruned epochs after `verifyAndSettleProRata` / `cancelOpenTask`, and gas bounds when a network accumulates up to 365 daily buckets.
2. **Staker Yield & Slashing Interaction:** Partial unbonding followed by `slashForFraud` before `withdrawUnbonded`, plus `restakeWorkerEarnings` / `_creditWorkerOrAutoStake` share minting math when `delegatedStake != totalDelegatedShares` post-slash.
3. **Global Solvency Edge Cases:** Behavior after a severe slashing event pushes `subscriptionPool + activeEscrowVolume > maxEscrowCapacity(networkId)`.
4. **Freemium Pool Accounting:** Zero-dust verification across `activeBps` (`0..1000`), `breakageBps` (`0..2500`), `70/30` split, empty-array fallback, and `lastNonZeroIdx` with trailing zero weights.
5. **Tether USDt Mainnet Compatibility:** Low-level `_safeTransfer` / `_safeTransferFrom` handling of void returns, `false` returns, reverting transfers, and blacklisted worker addresses.

---

## 8. Testnet Deployment Reference

| Network | Chain ID | Release Tag | `MockUSDT` (6 dec) | `MagmaComputeEscrow` | Status |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **Ethereum Sepolia (L1)** | `11155111` | `v0.2.0-beta` | `0x73d0b93c58657c6013ccaa5b0dfc456ba3965945` | `0x94ee3fd75c5d4856d095dc5b0e936d3561ec78b4` | Live legacy L1 baseline (`6/6` WDK E2E verified) |
| **Arbitrum Sepolia (L2)** | `421614` | `v0.6.x` | `0xDD0e2ccD94a2CF799A6cf7bc7AcFFab4b7f5D4e1` | `0x8be5B00a06C5B90361D26eC86ba287D52d25e74a` | Live legacy L2 baseline (`6/6` WDK + ERC-4337 verified) |
| **Arbitrum Sepolia (L2)** | `421614` | **`v0.9.0-freemium-pool`** | `0x7c09f2327eE588EF51Fa0850Cf5B88cF569a2a78` | `0x4E111568aA7b18FA85D4fd7D20DCf7D192f30E6D` | **Active Audit Target Bytecode** (`23,893 B`, `0.00065 ETH` total deploy gas, `6/6` E2E TXs verified on-chain) |

### 8.1 Verified Live On-Chain E2E Transactions — Arbitrum Sepolia (`v0.9.0-freemium-pool`)

| Step | Action | Transaction Hash | Verified On-Chain Post-State |
| :--- | :--- | :--- | :--- |
| **1** | `configureFreeTier(1, 300, 1000, 3600)` | `0xa1f18cec2ccc826e3389b413a453b147b811fb4fb2dd137835f0f79983b2d459` | `activeBps = 300` (3%), `breakageBps = 1000` (10%), `minSettlementInterval = 3600s` |
| **2** | `subscribe(1)` (Starter Pass: `10 mUSDt` / `200,000 CU`) | `0xffbc16428a6aa4a64f2dab139ad1f87cbd909f7e4e14c081e70f8b8bef6417cd` | `10,000,000 µUSDt` escrowed into expiry epoch bucket |
| **3** | `verifyAndSettleProRata(1, 1_000_000)` (`1.00 mUSDt` pro-rata) | `0x1abd7ad858f9e2455c3271baac5a06f49ddf9f4c018da90edd1181d0d7b13684` | `freeTierPool(1) = 30,000 µUSDt` (exact `3%`), `workerVaultBalance(1, worker) = 775,257 µUSDt` |

*Note: Production Mainnet L2 deployment is strictly gated on completion of this External Security Audit (`RM-08`), resolution of all Critical/High/Medium findings, and migration of `governance` to a multisig + timelock.*
