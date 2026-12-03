// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import "../MockUSDT.sol";
import "../MagmaComputeEscrow.sol";

interface Vm {
    function prank(address) external;
    function startPrank(address) external;
    function stopPrank() external;
    function warp(uint256) external;
    function expectRevert(bytes calldata) external;
}

/**
 * @dev Non-standard ERC-20 mock matching Tether Mainnet USDt (0xdAC17F958D2ee523a2206206994597C13D831ec7):
 *      `transfer`, `transferFrom`, and `approve` intentionally have VOID return values (returndata.length == 0).
 */
contract NonStandardUSDT {
    string public constant name = "Tether USD";
    string public constant symbol = "USDT";
    uint8 public constant decimals = 6;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 amount) external {
        require(to != address(0), "Zero address");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
    }

    function transfer(address to, uint256 amount) external {
        _transfer(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "Insufficient allowance");
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "Zero address");
        require(balanceOf[from] >= amount, "Insufficient balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

contract MagmaComputeEscrowTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 constant USDT = 1_000_000; // 6 decimals

    MockUSDT usdt;
    MagmaComputeEscrow escrow;

    address treasury = address(0x1001);
    address operator = address(0x2002);
    address staker = address(0x3003);
    address worker = address(0x4004);
    address intruder = address(0x5005);
    address client = address(0x6006);
    address sponsor = address(0x7007);

    function setUp() public {
        usdt = new MockUSDT();
        escrow = new MagmaComputeEscrow(address(usdt), treasury);

        // Mint fake USDt to all actors
        usdt.mint(operator, 20_000 * USDT);
        usdt.mint(staker, 80_000 * USDT);
        usdt.mint(client, 1_000 * USDT);
        usdt.mint(sponsor, 5_000 * USDT);

        // 1. Operator registers Verified Trust Network with 20,000 USDt self-bond (80/9/8/3 split)
        vm.startPrank(operator);
        usdt.approve(address(escrow), type(uint256).max);
        uint256 netId = escrow.registerTrustNetwork(
            "Magma Verified Alpha",
            MagmaComputeEscrow.TrustTier.Verified,
            8_000,
            900,
            800,
            20_000 * USDT
        );
        escrow.setWorkerApproval(netId, worker, true);
        vm.stopPrank();

        // 2. External Staker delegates 80,000 USDt -> Total Stake = 100,000 USDt (20% self-bond / 80% delegated)
        vm.startPrank(staker);
        usdt.approve(address(escrow), type(uint256).max);
        escrow.delegateStake(netId, 80_000 * USDT);
        vm.stopPrank();
    }

    function testEndToEndSubscription10UsdtSplit() public {
        // Operator creates Starter Chat & Code plan: 10 USDt / 30 days / 10,000 CU
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(
            1,
            "Starter Chat & Code",
            10 * USDT,
            30 days,
            10_000,
            1_200_000, // 1.20 USDt per 1k extra CU
            3,         // InteractiveChat (1) | CodingAgent (2)
            1,
            1
        );

        // Client subscribes for 10.00 USDt fake
        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        // Operator dispatches a 10.00 USDt Service Block from subscriptionPool
        vm.prank(operator);
        uint256 taskId = escrow.dispatchSubscriptionTask(1, keccak256("qvac-chat-block-1"), 10 * USDT, 1 hours);

        // Approved worker claims and completes before deadline
        vm.prank(worker);
        escrow.claimTask(taskId);

        // Intruder tries unsolicited submission -> MUST REVERT
        vm.prank(intruder);
        vm.expectRevert(bytes("Unsolicited work rejected"));
        escrow.submitResult(taskId, keccak256("fake-result"));

        // Assigned worker submits valid hash
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("verified-qvac-transcript"));

        // Operator verifies and settles
        vm.prank(operator);
        escrow.verifyAndSettle(taskId);

        // Check EXACT 10.00 USDt split:
        // Worker: 8.00 USDt credited to Worker Vault -> Worker redeems on-demand to WDK wallet
        assertEq(escrow.workerVaultBalance(1, worker), 8 * USDT);
        vm.prank(worker);
        escrow.redeemWorkerEarnings(1);
        assertEq(usdt.balanceOf(worker), 8 * USDT);

        // Operator: 0.90 USDt commission + 0.16 USDt (20% of 0.80 USDt staker yield) = 1.06 USDt
        vm.prank(operator);
        escrow.claimOperatorRewards(1);
        assertEq(usdt.balanceOf(operator), 1_060_000);

        // Staker: 0.64 USDt (80% of 0.80 USDt staker yield)
        assertEq(escrow.pendingStakerRewards(1, staker), 640_000);
        vm.prank(staker);
        escrow.claimStakerRewards(1);
        assertEq(usdt.balanceOf(staker), 640_000);

        // Protocol Treasury: 0.30 USDt
        escrow.withdrawProtocolFees();
        assertEq(usdt.balanceOf(treasury), 300_000);
    }

    function testExpiredLeasePaysZeroAndReopens() public {
        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        uint256 taskId = escrow.createTask(1, keccak256("batch-1"), 10 * USDT, 30 minutes);
        vm.stopPrank();

        vm.prank(worker);
        escrow.claimTask(taskId);

        // Fast-forward past 30 min deadline
        vm.warp(block.timestamp + 31 minutes);

        vm.prank(worker);
        vm.expectRevert(bytes("Lease expired"));
        escrow.submitResult(taskId, keccak256("late-result"));

        escrow.reclaimExpiredTask(taskId);
        assertEq(usdt.balanceOf(worker), 0);
    }

    function testFirstLossSlashingCascade() public {
        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        uint256 taskId = escrow.createTask(1, keccak256("privacy-job"), 10 * USDT, 1 hours);
        vm.stopPrank();

        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("corrupted-output"));
        vm.prank(operator);
        escrow.verifyAndSettle(taskId);

        // Governance proves fraud and slashes 25,000 USDt (10 USDt refund + 24,990 penalty)
        // Must take ALL 20,000 USDt from operator self-bond FIRST, then 5,000 USDt from delegated staker
        escrow.slashForFraud(taskId, 24_990 * USDT);

        assertEq(escrow.totalNetworkStake(1), 75_000 * USDT);
    }

    function testEcosystemBountyVaultWithAutoTapering() public {
        // Sponsor funds Bounty Vault with 500 USDt
        vm.startPrank(sponsor);
        usdt.approve(address(escrow), 500 * USDT);
        escrow.fundBountyVault(500 * USDT);
        vm.stopPrank();

        // Configure policy: 100 USDt/day cap, min 50k stake, auto-taper at 20 USDt daily commercial volume
        escrow.configureBountyPolicy(100 * USDT, 50_000 * USDT, 20 * USDT, sponsor);

        // Dispatch a 10 USDt Useful-Work Bounty (QVAC Genesis)
        vm.prank(sponsor);
        uint256 bountyTaskId = escrow.dispatchBountyTask(1, keccak256("qvac-genesis-chunk-1"), 10 * USDT, 1 hours);

        vm.prank(worker);
        escrow.claimTask(bountyTaskId);
        vm.prank(worker);
        escrow.submitResult(bountyTaskId, keccak256("genesis-output-1"));
        vm.prank(operator);
        escrow.verifyAndSettle(bountyTaskId);

        // Worker got 8 USDt in vault from real useful bounty work!
        assertEq(escrow.workerVaultBalance(1, worker), 8 * USDT);
        vm.prank(worker);
        escrow.redeemWorkerEarnings(1);
        assertEq(usdt.balanceOf(worker), 8 * USDT);
    }

    function testProRataSubscriptionRestakeAndEpochBreakage() public {
        // Operator creates 10 USDt / 10,000 CU plan
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Starter", 10 * USDT, 30 days, 10_000, 1_200_000, 3, 1, 1);

        // Client subscribes for 10.00 USDt
        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        // Operator opens session reserving up to 10 USDt, Worker executes ONLY 1,000 CU (= 1.00 USDt pro-rata!)
        vm.prank(operator);
        uint256 taskId = escrow.dispatchSubscriptionTask(1, keccak256("chat-session-pro-rata"), 10 * USDT, 1 hours);
        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("1000-cu-transcript"));

        // Settle ONLY 1.00 USDt pro-rata; 9.00 USDt return safely to subscriptionPool
        vm.prank(operator);
        escrow.verifyAndSettleProRata(taskId, 1 * USDT);

        // Worker earned 0.80 USDt in vault -> converts it into Delegated Staking (Restake!)
        assertEq(escrow.workerVaultBalance(1, worker), 800_000);
        vm.prank(worker);
        escrow.restakeWorkerEarnings(1, 800_000);
        assertEq(escrow.workerVaultBalance(1, worker), 0);
        assertEq(escrow.totalNetworkStake(1), 100_000 * USDT + 800_000);

        // End of Month (after 30-day billing period expires): settle 9.00 USDt Breakage (40% Worker / 30% Staker / 27% Operator / 3% Protocol)
        vm.warp(block.timestamp + 31 days);

        address[] memory workers = new address[](1);
        workers[0] = worker;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1_000;

        vm.prank(operator);
        escrow.settleEpochBreakage(1, 9 * USDT, workers, weights);

        // Worker gets 40% of 9.00 = 3.60 USDt in vault -> clicks Redeem!
        assertEq(escrow.workerVaultBalance(1, worker), 3_600_000);
        vm.prank(worker);
        escrow.redeemWorkerEarnings(1);
        assertEq(usdt.balanceOf(worker), 3_600_000);

        // Protocol gets 3% of 1.00 (0.03) + 3% of 9.00 (0.27) = 0.30 USDt total!
        escrow.withdrawProtocolFees();
        assertEq(usdt.balanceOf(treasury), 300_000);
    }

    function testWorkerAutoStakeFlywheel() public {
        // Worker turns ON Auto-Stake -> future earnings automatically compound into Delegated Stake!
        vm.prank(worker);
        escrow.setWorkerAutoStake(1, true);

        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        uint256 taskId = escrow.createTask(1, keccak256("batch-autostake"), 10 * USDT, 1 hours);
        vm.stopPrank();

        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("done"));
        vm.prank(operator);
        escrow.verifyAndSettle(taskId);

        assertEq(escrow.workerVaultBalance(1, worker), 0);
        assertEq(escrow.totalNetworkStake(1), 100_000 * USDT + 8 * USDT);
    }

    function test_NonStandardTetherMainnetUSDT_SafeTransfer() public {
        // Deploy void-returning Tether Mainnet-compatible USDT and a fresh escrow pointing to it
        NonStandardUSDT nsUsdt = new NonStandardUSDT();
        MagmaComputeEscrow nsEscrow = new MagmaComputeEscrow(address(nsUsdt), treasury);

        nsUsdt.mint(operator, 20_000 * USDT);
        nsUsdt.mint(staker, 80_000 * USDT);
        nsUsdt.mint(client, 100 * USDT);

        // 1. registerTrustNetwork + approve worker + create subscription plan
        vm.startPrank(operator);
        nsUsdt.approve(address(nsEscrow), type(uint256).max);
        uint256 netId = nsEscrow.registerTrustNetwork(
            "Magma Tether Mainnet Compat",
            MagmaComputeEscrow.TrustTier.Verified,
            8_000,
            900,
            800,
            20_000 * USDT
        );
        nsEscrow.setWorkerApproval(netId, worker, true);
        uint256 planId = nsEscrow.createSubscriptionPlan(
            netId,
            "Starter Chat & Code",
            10 * USDT,
            30 days,
            10_000,
            1_200_000,
            3,
            1,
            1
        );
        vm.stopPrank();

        // 2. Delegate stake (80k -> 100k total stake, 20% self-bond / 80% delegated)
        vm.startPrank(staker);
        nsUsdt.approve(address(nsEscrow), type(uint256).max);
        nsEscrow.delegateStake(netId, 80_000 * USDT);
        vm.stopPrank();

        // 3. Client subscribes for 10.00 USDT
        vm.startPrank(client);
        nsUsdt.approve(address(nsEscrow), 10 * USDT);
        nsEscrow.subscribe(planId);
        vm.stopPrank();

        // 4. Operator dispatches a 10.00 USDT subscription session
        vm.prank(operator);
        uint256 taskId = nsEscrow.dispatchSubscriptionTask(netId, keccak256("tether-mainnet-session"), 10 * USDT, 1 hours);

        // 5. Worker claims and submits result
        vm.prank(worker);
        nsEscrow.claimTask(taskId);
        vm.prank(worker);
        nsEscrow.submitResult(taskId, keccak256("tether-mainnet-output"));

        // 6. Pro-rata settle 2.00 USDT (8.00 USDT returned to subscriptionPool)
        vm.prank(operator);
        nsEscrow.verifyAndSettleProRata(taskId, 2 * USDT);

        // 7. Worker redeems earnings (80% of 2.00 = 1.60 USDT)
        assertEq(nsEscrow.workerVaultBalance(netId, worker), 1_600_000);
        vm.prank(worker);
        nsEscrow.redeemWorkerEarnings(netId);
        assertEq(nsEscrow.workerVaultBalance(netId, worker), 0);
        assertEq(nsUsdt.balanceOf(worker), 1_600_000);

        // 8. Operator claims commission + self-bond yield (0.18 + 0.032 = 0.212 USDT)
        vm.prank(operator);
        nsEscrow.claimOperatorRewards(netId);
        assertEq(nsUsdt.balanceOf(operator), 212_000);

        // 9. Staker claims delegated yield (80% of 0.16 = 0.128 USDT)
        vm.prank(staker);
        nsEscrow.claimStakerRewards(netId);
        assertEq(nsUsdt.balanceOf(staker), 128_000);

        // 10. Protocol Treasury withdraws 3% fee (0.06 USDT)
        nsEscrow.withdrawProtocolFees();
        assertEq(nsUsdt.balanceOf(treasury), 60_000);

        // 11. Conservation of funds: Client spent 10, Escrow retains 100k stake + 8 unused subscriptionPool
        assertEq(nsUsdt.balanceOf(client), 90 * USDT);
        assertEq(nsUsdt.balanceOf(address(nsEscrow)), 100_000 * USDT + 8 * USDT);
    }

    function test_BreakageIntervalGuard_And_TwoStepGovernance() public {
        // --- Part 1: Epoch Breakage Interval Guard ---
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Starter", 10 * USDT, 30 days, 10_000, 1_200_000, 3, 1, 1);

        vm.startPrank(client);
        usdt.approve(address(escrow), 20 * USDT);
        escrow.subscribe(planId);
        escrow.subscribe(planId);
        vm.stopPrank();

        // Only governance can configure minBreakageInterval
        vm.prank(intruder);
        vm.expectRevert(bytes("Only governance"));
        escrow.setMinBreakageInterval(30 days);

        escrow.setMinBreakageInterval(30 days);
        assertEq(escrow.minBreakageInterval(), 30 days);

        vm.warp(1_700_000_000);

        address[] memory workers = new address[](1);
        workers[0] = worker;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1_000;

        // First epoch breakage succeeds immediately and records lastBreakageAt
        vm.prank(operator);
        escrow.settleEpochBreakage(1, 5 * USDT, workers, weights);
        assertEq(escrow.lastBreakageAt(1), 1_700_000_000);

        // Second breakage before 30 days MUST revert with BreakageIntervalNotElapsed()
        vm.warp(1_700_000_000 + 29 days);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.BreakageIntervalNotElapsed.selector));
        escrow.settleEpochBreakage(1, 5 * USDT, workers, weights);

        // After 30 days have elapsed, second breakage succeeds
        vm.warp(1_700_000_000 + 30 days);
        vm.prank(operator);
        escrow.settleEpochBreakage(1, 5 * USDT, workers, weights);
        assertEq(escrow.lastBreakageAt(1), 1_700_000_000 + 30 days);

        // --- Part 2: 2-Step Governance Transfer ---
        address newGov = address(0x9009);

        vm.prank(intruder);
        vm.expectRevert(bytes("Only governance"));
        escrow.proposeGovernance(newGov);

        vm.expectRevert(bytes("Zero governance"));
        escrow.proposeGovernance(address(0));

        // Step 1: Current governance proposes newGov (does NOT transfer yet)
        escrow.proposeGovernance(newGov);
        assertEq(escrow.pendingGovernance(), newGov);
        assertEq(escrow.governance(), address(this));

        // Intruder cannot accept
        vm.prank(intruder);
        vm.expectRevert(bytes("Only pending governance"));
        escrow.acceptGovernance();

        // Step 2: Pending governance accepts transfer
        vm.prank(newGov);
        escrow.acceptGovernance();
        assertEq(escrow.governance(), newGov);
        assertEq(escrow.pendingGovernance(), address(0));

        // Old governance loses privileges; new governance holds full control
        vm.expectRevert(bytes("Only governance"));
        escrow.setMinBreakageInterval(7 days);

        vm.prank(newGov);
        escrow.setMinBreakageInterval(7 days);
        assertEq(escrow.minBreakageInterval(), 7 days);
    }

    function test_SubscribeRevertsWhenExceeding2to1CollateralCap() public {
        // Total stake = 100,000 USDt -> maxEscrowCapacity = 50,000 USDt (2:1 collateral)
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Enterprise 30k", 30_000 * USDT, 30 days, 1_000_000, 1_000_000, 31, 1, 3);

        usdt.mint(client, 100_000 * USDT);
        vm.startPrank(client);
        usdt.approve(address(escrow), type(uint256).max);

        // First 30,000 USDt subscription fits within 50,000 USDt cap
        escrow.subscribe(planId);

        // Second 30,000 USDt subscription pushes liabilities to 60,000 > 50,000 -> MUST REVERT
        vm.expectRevert(bytes("Exceeds Trust Network collateral capacity"));
        escrow.subscribe(planId);

        // Direct task of 20,000 USDt hits exact 50,000 USDt global cap (30k sub + 20k escrow) -> PASS
        escrow.createTask(1, keccak256("cap-exact"), 20_000 * USDT, 1 hours);

        // Any 1 additional wei of direct task exceeds global 2:1 cap -> MUST REVERT
        vm.expectRevert(bytes("Exceeds Trust Network collateral capacity"));
        escrow.createTask(1, keccak256("cap-overflow"), 1, 1 hours);
        vm.stopPrank();
    }

    function test_TopUpRevertsWhenExceeding2to1CollateralCap() public {
        // Total stake = 100,000 USDt -> maxEscrowCapacity = 50,000 USDt
        // Plan price 49,000 USDt, topUpPricePer1kCu = 1,000 USDt
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Heavy 49k", 49_000 * USDT, 30 days, 1_000_000, 1_000 * USDT, 31, 1, 3);

        usdt.mint(client, 60_000 * USDT);
        vm.startPrank(client);
        usdt.approve(address(escrow), type(uint256).max);

        uint256 subId = escrow.subscribe(planId);

        // Top-up of 1,001 CU costs 1,001 USDt -> 49,000 + 1,001 = 50,001 > 50,000 -> MUST REVERT
        vm.expectRevert(bytes("Exceeds Trust Network collateral capacity"));
        escrow.topUpSubscription(subId, 1_001);

        // Top-up of 1,000 CU costs exactly 1,000 USDt -> 50,000 == 50,000 -> PASS
        escrow.topUpSubscription(subId, 1_000);
        vm.stopPrank();

        (uint256 subPool, uint256 activeEscrow) = _getPoolAndEscrow(1);
        assertEq(subPool, 50_000 * USDT);
        assertEq(activeEscrow, 0);
    }

    function test_UnbondingRevertsIfBreachingActiveSubscriptionCollateral() public {
        // Total stake = 100,000 USDt (20,000 self-bond + 80,000 delegated)
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Enterprise 30k", 30_000 * USDT, 30 days, 1_000_000, 0, 31, 1, 3);

        usdt.mint(client, 30_000 * USDT);
        vm.startPrank(client);
        usdt.approve(address(escrow), 30_000 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        // 30,000 USDt active subscriptionPool requires >= 60,000 USDt active stake (20k self-bond + 40k active delegated).
        // Unbonding 40,001 USDt leaves only 59,999 USDt active stake -> capacity 29,999.5 < 30,000 -> MUST REVERT
        vm.prank(staker);
        vm.expectRevert(bytes("Network capacity locked by active liabilities"));
        escrow.requestUnbonding(1, 40_001 * USDT);

        // Unbonding exactly 40,000 USDt leaves 60,000 USDt active stake -> capacity 30,000 >= 30,000 -> PASS
        vm.prank(staker);
        escrow.requestUnbonding(1, 40_000 * USDT);

        // Any further unbonding while subscriptionPool is 30,000 USDt -> MUST REVERT
        vm.prank(staker);
        vm.expectRevert(bytes("Network capacity locked by active liabilities"));
        escrow.requestUnbonding(1, 1);

        // After 7-day unbonding period, withdrawing the approved 40,000 USDt succeeds
        vm.warp(block.timestamp + 7 days);
        vm.prank(staker);
        escrow.withdrawUnbonded(1, 0);
        assertEq(usdt.balanceOf(staker), 40_000 * USDT);
        assertEq(escrow.totalNetworkStake(1), 60_000 * USDT);
    }

    function test_BreakageRevertsBeforeSubscriptionExpiry() public {
        // Even with minBreakageInterval == 0, operator CANNOT liquidate unexpired subscriptions
        assertEq(escrow.minBreakageInterval(), 0);

        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Starter", 10 * USDT, 30 days, 10_000, 1_200_000, 3, 1, 1);

        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        address[] memory workers = new address[](1);
        workers[0] = worker;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1_000;

        // Day 15: subscription is still active -> expired == 0, unexpired == 10 USDt -> MUST REVERT
        vm.warp(t0 + 15 days);
        assertEq(escrow.expiredSubscriptionPool(1), 0);
        assertEq(escrow.unexpiredSubscriptionPool(1), 10 * USDT);

        vm.prank(operator);
        vm.expectRevert(bytes("Exceeds expired subscription breakage"));
        escrow.settleEpochBreakage(1, 1 * USDT, workers, weights);

        // Day 31 (past expiry epoch): all 10 USDt become eligible for breakage -> PASS
        vm.warp(t0 + 31 days);
        assertEq(escrow.expiredSubscriptionPool(1), 10 * USDT);
        assertEq(escrow.unexpiredSubscriptionPool(1), 0);

        vm.prank(operator);
        escrow.settleEpochBreakage(1, 10 * USDT, workers, weights);
        assertEq(escrow.expiredSubscriptionPool(1), 0);
        assertEq(escrow.unexpiredSubscriptionPool(1), 0);
    }

    function test_BreakageSettlesOnlyExpiredBucketProtectingActiveSubscriber() public {
        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        address alice = client;
        address bob = address(0x8008);
        usdt.mint(bob, 100 * USDT);

        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Starter", 10 * USDT, 30 days, 10_000, 1_200_000, 3, 1, 1);

        // Day 0: Alice subscribes for 10 USDt (expires Day 30) and consumes 2 USDt -> 8 USDt left in Alice's bucket
        vm.startPrank(alice);
        usdt.approve(address(escrow), 10 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        vm.prank(operator);
        uint256 taskId = escrow.dispatchSubscriptionTask(1, keccak256("alice-usage"), 10 * USDT, 1 hours);
        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("alice-output"));
        vm.prank(operator);
        escrow.verifyAndSettleProRata(taskId, 2 * USDT);

        // Day 20: Bob subscribes for 10 USDt (expires Day 50)
        vm.warp(t0 + 20 days);
        vm.startPrank(bob);
        usdt.approve(address(escrow), 10 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        // Day 31: Alice's 8 USDt expired; Bob's 10 USDt are still active and 100% protected!
        vm.warp(t0 + 31 days);
        assertEq(escrow.expiredSubscriptionPool(1), 8 * USDT);
        assertEq(escrow.unexpiredSubscriptionPool(1), 10 * USDT);

        address[] memory workers = new address[](1);
        workers[0] = worker;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1_000;

        // Trying to liquidate even 1 wei above Alice's 8 USDt -> MUST REVERT
        vm.prank(operator);
        vm.expectRevert(bytes("Exceeds expired subscription breakage"));
        escrow.settleEpochBreakage(1, 8 * USDT + 1, workers, weights);

        // Liquidating Alice's exact 8 USDt succeeds while leaving Bob's 10 USDt untouched
        vm.prank(operator);
        escrow.settleEpochBreakage(1, 8 * USDT, workers, weights);

        (uint256 subPoolAfter, ) = _getPoolAndEscrow(1);
        assertEq(subPoolAfter, 10 * USDT);
        assertEq(escrow.expiredSubscriptionPool(1), 0);
        assertEq(escrow.unexpiredSubscriptionPool(1), 10 * USDT);

        // Day 51: Bob's 10 USDt are now expired and eligible
        vm.warp(t0 + 51 days);
        assertEq(escrow.expiredSubscriptionPool(1), 10 * USDT);
        assertEq(escrow.unexpiredSubscriptionPool(1), 0);
    }

    function testFuzz_GlobalSolvencyAndBucketConservationInvariant(
        uint96 priceA,
        uint96 priceB,
        uint16 usedBps
    ) public {
        uint256 aPrice = (uint256(priceA) % (24_999 * USDT)) + 1 * USDT;
        uint256 bPrice = (uint256(priceB) % (24_999 * USDT)) + 1 * USDT;
        uint256 bps = (uint256(usedBps) % 10_000) + 1;

        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        address alice = client;
        address bob = address(0x8008);
        usdt.mint(alice, aPrice);
        usdt.mint(bob, bPrice);

        vm.startPrank(operator);
        uint256 planA = escrow.createSubscriptionPlan(1, "Plan A", aPrice, 30 days, 10_000, 0, 3, 1, 1);
        uint256 planB = escrow.createSubscriptionPlan(1, "Plan B", bPrice, 30 days, 10_000, 0, 3, 1, 1);
        vm.stopPrank();

        // Day 0: Alice subscribes to Plan A
        vm.startPrank(alice);
        usdt.approve(address(escrow), aPrice);
        escrow.subscribe(planA);
        vm.stopPrank();
        _assertGlobalInvariants(1);

        // Day 10: Alice uses `usedAmount` pro-rata from Plan A
        vm.warp(t0 + 10 days);
        uint256 usedAmount = (aPrice * bps) / 10_000;
        if (usedAmount == 0) usedAmount = 1;

        vm.prank(operator);
        uint256 taskId = escrow.dispatchSubscriptionTask(1, keccak256("fuzz-session"), aPrice, 1 hours);
        _assertGlobalInvariants(1);

        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("fuzz-result"));
        vm.prank(operator);
        escrow.verifyAndSettleProRata(taskId, usedAmount);
        _assertGlobalInvariants(1);

        // Day 20: Bob subscribes to Plan B (expires Day 50)
        vm.warp(t0 + 20 days);
        vm.startPrank(bob);
        usdt.approve(address(escrow), bPrice);
        escrow.subscribe(planB);
        vm.stopPrank();
        _assertGlobalInvariants(1);

        // Day 31: Only Alice's unused balance is expired; Bob's full bPrice remains protected
        vm.warp(t0 + 31 days);
        uint256 remainingA = aPrice - usedAmount;
        assertEq(escrow.expiredSubscriptionPool(1), remainingA);
        assertEq(escrow.unexpiredSubscriptionPool(1), bPrice);
        _assertGlobalInvariants(1);

        if (remainingA > 0) {
            address[] memory workers = new address[](1);
            workers[0] = worker;
            uint256[] memory weights = new uint256[](1);
            weights[0] = 1_000;

            vm.prank(operator);
            escrow.settleEpochBreakage(1, remainingA, workers, weights);

            assertEq(escrow.expiredSubscriptionPool(1), 0);
            assertEq(escrow.unexpiredSubscriptionPool(1), bPrice);
            _assertGlobalInvariants(1);
        }
    }

    // -------------------------------------------------------------------------
    // KZ-021b (v0.9.0-freemium-pool) — Per-Network Freemium Pool Tests (Option A+)
    // -------------------------------------------------------------------------

    function test_FreeTierDefaultZeroPreservesExact80_9_8_3Split() public {
        (uint16 aBps, uint16 bBps, uint64 minInt, uint64 lastAt) = escrow.freeTierConfig(1);
        assertEq(aBps, 0);
        assertEq(bBps, 0);
        assertEq(minInt, 0);
        assertEq(lastAt, 0);
        assertEq(escrow.freeTierPool(1), 0);

        vm.startPrank(client);
        usdt.approve(address(escrow), 10 * USDT);
        uint256 taskId = escrow.createTask(1, keccak256("default-split-check"), 10 * USDT, 1 hours);
        vm.stopPrank();

        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("done-default"));
        vm.prank(operator);
        escrow.verifyAndSettle(taskId);

        assertEq(escrow.freeTierPool(1), 0);
        assertEq(escrow.workerVaultBalance(1, worker), 8 * USDT);
        assertEq(escrow.pendingStakerRewards(1, staker), 640_000);
        assertEq(escrow.protocolAccruedFees(), 300_000);

        vm.prank(operator);
        escrow.claimOperatorRewards(1);
        assertEq(usdt.balanceOf(operator), 1_060_000);
    }

    function test_FreeTierFundingFromCommercialAndBreakageExcludesBounty() public {
        // Configure 5% active commercial revenue + 20% expired breakage into Free Tier Pool
        vm.prank(operator);
        escrow.configureFreeTier(1, 500, 2_000, 0);

        // 1. Commercial DirectClient task (100 USDt) -> 5 USDt into freeTierPool, 3% protocol preserved
        vm.startPrank(client);
        usdt.approve(address(escrow), 500 * USDT);
        uint256 commTask = escrow.createTask(1, keccak256("comm-100"), 100 * USDT, 1 hours);
        vm.stopPrank();

        vm.prank(worker);
        escrow.claimTask(commTask);
        vm.prank(worker);
        escrow.submitResult(commTask, keccak256("comm-out"));
        vm.prank(operator);
        escrow.verifyAndSettle(commTask);

        assertEq(escrow.freeTierPool(1), 5 * USDT);
        // Protocol gets 3.00 USDt + up to 2 wei integer-division dust
        uint256 protoAfterComm = escrow.protocolAccruedFees();
        assertLe(3 * USDT, protoAfterComm);
        assertLe(protoAfterComm, 3 * USDT + 2);

        // 2. EcosystemBounty task (100 USDt) MUST NOT feed freeTierPool (no circular subsidy!)
        vm.startPrank(sponsor);
        usdt.approve(address(escrow), 200 * USDT);
        escrow.fundBountyVault(200 * USDT);
        vm.stopPrank();
        escrow.configureBountyPolicy(500 * USDT, 50_000 * USDT, 0, sponsor);

        vm.prank(sponsor);
        uint256 bountyTask = escrow.dispatchBountyTask(1, keccak256("bounty-100"), 100 * USDT, 1 hours);
        vm.prank(worker);
        escrow.claimTask(bountyTask);
        vm.prank(worker);
        escrow.submitResult(bountyTask, keccak256("bounty-out"));
        vm.prank(operator);
        escrow.verifyAndSettle(bountyTask);

        assertEq(escrow.freeTierPool(1), 5 * USDT);

        // 3. Expired Subscription Breakage (100 USDt) -> 20 USDt into freeTierPool (total 25 USDt)
        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Pro 100", 100 * USDT, 30 days, 200_000, 60_000, 3, 1, 1);

        vm.prank(client);
        escrow.subscribe(planId);

        vm.warp(t0 + 31 days);
        address[] memory workers = new address[](1);
        workers[0] = worker;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1_000;

        vm.prank(operator);
        escrow.settleEpochBreakage(1, 100 * USDT, workers, weights);
        assertEq(escrow.freeTierPool(1), 25 * USDT);

        // 4. Optional sponsor top-up (Option A+): fundFreeTierPool adds directly to Network #1 only
        vm.startPrank(sponsor);
        usdt.approve(address(escrow), 50 * USDT);
        escrow.fundFreeTierPool(1, 50 * USDT);
        vm.stopPrank();
        assertEq(escrow.freeTierPool(1), 75 * USDT);
    }

    function test_FreeTierConfigBoundsAndEffectiveWorkerFloor() public {
        // Only operator can configure
        vm.prank(intruder);
        vm.expectRevert(bytes("Only network operator"));
        escrow.configureFreeTier(1, 500, 1_000, 0);

        // Exceeding activeBps (> 1000) or breakageBps (> 2500) reverts
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.InvalidFreeTierBps.selector));
        escrow.configureFreeTier(1, 1_001, 1_000, 0);

        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.InvalidFreeTierBps.selector));
        escrow.configureFreeTier(1, 500, 2_501, 0);

        // Register a second network with minimum workerBps = 5200 (52%) to test effective >= 50% floor
        address op2 = address(0x2222);
        usdt.mint(op2, 20_000 * USDT);
        vm.startPrank(op2);
        usdt.approve(address(escrow), 20_000 * USDT);
        uint256 net2 = escrow.registerTrustNetwork("Lean Split Net", MagmaComputeEscrow.TrustTier.Open, 5_200, 2_500, 2_000, 20_000 * USDT);

        // activeBps = 500 -> effective worker share = 5200 * 9200 / 9700 = 4931 < 5000 -> MUST REVERT
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.WorkerShareTooLow.selector));
        escrow.configureFreeTier(net2, 500, 1_000, 0);

        // activeBps = 300 -> effective worker share = 5200 * 9400 / 9700 = 5039 >= 5000 -> PASS
        escrow.configureFreeTier(net2, 300, 1_000, 0);
        vm.stopPrank();

        // Governance global floor for settlement interval
        escrow.setGlobalMinFreeSettlementInterval(1 days);
        assertEq(escrow.globalMinFreeSettlementInterval(), 1 days);

        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.IntervalBelowGlobalMinimum.selector));
        escrow.configureFreeTier(1, 500, 1_000, 12 hours);

        vm.prank(operator);
        escrow.configureFreeTier(1, 500, 1_000, 1 days);
        (uint16 aBps, uint16 bBps, uint64 minInt, ) = escrow.freeTierConfig(1);
        assertEq(aBps, 500);
        assertEq(bBps, 1_000);
        assertEq(minInt, 1 days);
    }

    function test_SettleFreeTierPool_70Compute_30Conversion_AndAutoStake() public {
        address laptopA = address(0xA11A); // 8GB laptop with Auto-Stake ON
        address laptopB = address(0xB22B); // 8GB laptop with Auto-Stake OFF
        address referrerC = address(0xC33C); // Conversion attribution worker

        vm.prank(laptopA);
        escrow.setWorkerAutoStake(1, true);

        // Sponsor seeds Network #1 Free Tier Pool with 150 USDt
        vm.startPrank(sponsor);
        usdt.approve(address(escrow), 150 * USDT);
        escrow.fundFreeTierPool(1, 150 * USDT);
        vm.stopPrank();

        // Settlement #1: 100 USDt -> 70 USDt Compute (75/25 -> 52.50 laptopA auto-staked, 17.50 laptopB) + 30 USDt Conversion (referrerC)
        address[] memory cWorkers = new address[](2);
        cWorkers[0] = laptopA;
        cWorkers[1] = laptopB;
        uint256[] memory cWeights = new uint256[](2);
        cWeights[0] = 300;
        cWeights[1] = 100;

        address[] memory vWorkers = new address[](1);
        vWorkers[0] = referrerC;
        uint256[] memory vWeights = new uint256[](1);
        vWeights[0] = 1;

        vm.prank(operator);
        escrow.settleFreeTierPool(1, 100 * USDT, cWorkers, cWeights, vWorkers, vWeights, keccak256("free-epoch-1"));

        assertEq(escrow.freeTierPool(1), 50 * USDT);
        // laptopA auto-staked 52.50 USDt directly into delegated stake
        assertEq(escrow.workerVaultBalance(1, laptopA), 0);
        assertEq(escrow.totalNetworkStake(1), 100_000 * USDT + 52_500_000);
        // laptopB & referrerC pull-redeem via SafeERC20
        assertEq(escrow.workerVaultBalance(1, laptopB), 17_500_000);
        assertEq(escrow.workerVaultBalance(1, referrerC), 30_000_000);

        vm.prank(laptopB);
        escrow.redeemWorkerEarnings(1);
        assertEq(usdt.balanceOf(laptopB), 17_500_000);

        vm.prank(referrerC);
        escrow.redeemWorkerEarnings(1);
        assertEq(usdt.balanceOf(referrerC), 30_000_000);

        // Settlement #2: 50 USDt with NO conversions -> 100% redirects to verified compute workers!
        address[] memory emptyW = new address[](0);
        uint256[] memory emptyWt = new uint256[](0);
        address[] memory singleC = new address[](1);
        singleC[0] = laptopB;
        uint256[] memory singleCWt = new uint256[](1);
        singleCWt[0] = 500;

        vm.prank(operator);
        escrow.settleFreeTierPool(1, 50 * USDT, singleC, singleCWt, emptyW, emptyWt, keccak256("free-epoch-2"));

        assertEq(escrow.freeTierPool(1), 0);
        assertEq(escrow.workerVaultBalance(1, laptopB), 50 * USDT);
    }

    function test_SettleFreeTierPool_Guards_Interval_Cap_ZeroProof_SolvencyIsolation() public {
        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        // Client buys 100 USDt subscription (must stay 100% isolated from Free Tier settlements)
        vm.prank(operator);
        uint256 planId = escrow.createSubscriptionPlan(1, "Starter", 100 * USDT, 30 days, 200_000, 60_000, 3, 1, 1);
        vm.startPrank(client);
        usdt.approve(address(escrow), 100 * USDT);
        escrow.subscribe(planId);
        vm.stopPrank();

        // Fund 50 USDt into freeTierPool & enforce 7-day settlement interval via governance
        vm.startPrank(sponsor);
        usdt.approve(address(escrow), 50 * USDT);
        escrow.fundFreeTierPool(1, 50 * USDT);
        vm.stopPrank();
        escrow.setGlobalMinFreeSettlementInterval(7 days);

        address[] memory oneW = new address[](1);
        oneW[0] = worker;
        uint256[] memory oneWt = new uint256[](1);
        oneWt[0] = 100;
        address[] memory emptyW = new address[](0);
        uint256[] memory emptyWt = new uint256[](0);

        // Guard 1: Zero or exceeding amount
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.InvalidFreeTierAmount.selector));
        escrow.settleFreeTierPool(1, 0, oneW, oneWt, emptyW, emptyWt, keccak256("p"));

        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.InvalidFreeTierAmount.selector));
        escrow.settleFreeTierPool(1, 50 * USDT + 1, oneW, oneWt, emptyW, emptyWt, keccak256("p"));

        // Guard 2: Empty proof root
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.EmptyEpochProofRoot.selector));
        escrow.settleFreeTierPool(1, 10 * USDT, oneW, oneWt, emptyW, emptyWt, bytes32(0));

        // Guard 3: Too many workers (> 100)
        address[] memory tooManyW = new address[](101);
        uint256[] memory tooManyWt = new uint256[](101);
        for (uint256 i = 0; i < 101; i++) {
            tooManyW[i] = address(uint160(0x10000 + i));
            tooManyWt[i] = 1;
        }
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.TooManyWorkers.selector));
        escrow.settleFreeTierPool(1, 10 * USDT, tooManyW, tooManyWt, emptyW, emptyWt, keccak256("p"));

        // Guard 4: Zero address worker with positive weight
        address[] memory zeroW = new address[](1);
        zeroW[0] = address(0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.ZeroWorker.selector));
        escrow.settleFreeTierPool(1, 10 * USDT, zeroW, oneWt, emptyW, emptyWt, keccak256("p"));

        // Guard 5: Both worker lists empty
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.NoEligibleWorkers.selector));
        escrow.settleFreeTierPool(1, 10 * USDT, emptyW, emptyWt, emptyW, emptyWt, keccak256("p"));

        // Guard 6: Interval enforcement (first passes, 6d later reverts, 7d later passes)
        vm.prank(operator);
        escrow.settleFreeTierPool(1, 20 * USDT, oneW, oneWt, emptyW, emptyWt, keccak256("epoch-1"));

        vm.warp(t0 + 6 days);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MagmaComputeEscrow.FreeSettlementIntervalNotElapsed.selector));
        escrow.settleFreeTierPool(1, 30 * USDT, oneW, oneWt, emptyW, emptyWt, keccak256("epoch-2-early"));

        vm.warp(t0 + 7 days);
        vm.prank(operator);
        escrow.settleFreeTierPool(1, 30 * USDT, oneW, oneWt, emptyW, emptyWt, keccak256("epoch-2"));

        // Solvency isolation: active subscriptionPool and collateral completely untouched!
        assertEq(escrow.freeTierPool(1), 0);
        (uint256 subPool, uint256 activeEscrow) = _getPoolAndEscrow(1);
        assertEq(subPool, 100 * USDT);
        assertEq(activeEscrow, 0);
        assertEq(escrow.unexpiredSubscriptionPool(1), 100 * USDT);
        assertEq(escrow.totalNetworkStake(1), 100_000 * USDT);
    }

    function testFuzz_FreeTierConservationAnd2to1SolvencyInvariant(
        uint96 subPrice,
        uint16 activeBps,
        uint16 breakageBps,
        uint16 usedBps
    ) public {
        uint256 price = (uint256(subPrice) % (20_000 * USDT)) + 10 * USDT;
        uint16 aBps = uint16(uint256(activeBps) % 1_001);
        uint16 bBps = uint16(uint256(breakageBps) % 2_501);
        uint256 uBps = (uint256(usedBps) % 9_999) + 1;

        uint256 t0 = 1_700_000_000;
        vm.warp(t0);

        address laptopA = address(0xA11A);
        address laptopB = address(0xB22B);
        address referrerC = address(0xC33C);

        vm.startPrank(operator);
        escrow.configureFreeTier(1, aBps, bBps, 0);
        uint256 planId = escrow.createSubscriptionPlan(1, "Fuzz Plan", price, 30 days, 200_000, 60_000, 3, 1, 1);
        vm.stopPrank();

        usdt.mint(client, price);
        vm.startPrank(client);
        usdt.approve(address(escrow), price);
        escrow.subscribe(planId);
        vm.stopPrank();
        _assertGlobalInvariants(1);

        // Execute partial commercial session -> feeds freeTierPool by aBps
        uint256 usedAmount = (price * uBps) / 10_000;
        if (usedAmount == 0) usedAmount = 1;
        if (usedAmount >= price) usedAmount = price - 1;

        vm.prank(operator);
        uint256 taskId = escrow.dispatchSubscriptionTask(1, keccak256("fuzz-free-session"), price, 1 hours);
        vm.prank(worker);
        escrow.claimTask(taskId);
        vm.prank(worker);
        escrow.submitResult(taskId, keccak256("fuzz-free-result"));
        vm.prank(operator);
        escrow.verifyAndSettleProRata(taskId, usedAmount);
        _assertGlobalInvariants(1);

        // Warp past expiry and settle breakage -> feeds freeTierPool by bBps
        vm.warp(t0 + 31 days);
        uint256 remainingBreakage = price - usedAmount;
        address[] memory bWorkers = new address[](1);
        bWorkers[0] = worker;
        uint256[] memory bWeights = new uint256[](1);
        bWeights[0] = 1_000;

        vm.prank(operator);
        escrow.settleEpochBreakage(1, remainingBreakage, bWorkers, bWeights);
        _assertGlobalInvariants(1);

        // Settle entire accumulated freeTierPool (exact 0-wei conservation check on distribution!)
        uint256 poolBal = escrow.freeTierPool(1);
        if (poolBal > 0) {
            address[] memory cWorkers = new address[](2);
            cWorkers[0] = laptopA;
            cWorkers[1] = laptopB;
            uint256[] memory cWeights = new uint256[](2);
            cWeights[0] = 7;
            cWeights[1] = 3;

            address[] memory vWorkers = new address[](1);
            vWorkers[0] = referrerC;
            uint256[] memory vWeights = new uint256[](1);
            vWeights[0] = 1;

            vm.prank(operator);
            escrow.settleFreeTierPool(1, poolBal, cWorkers, cWeights, vWorkers, vWeights, keccak256("fuzz-free-root"));

            assertEq(escrow.freeTierPool(1), 0);
            assertEq(
                escrow.workerVaultBalance(1, laptopA) +
                    escrow.workerVaultBalance(1, laptopB) +
                    escrow.workerVaultBalance(1, referrerC),
                poolBal
            );
        }

        // Global contract balance conservation check (at most 2 wei integer share rounding dust from accRewardPerShare)
        (uint256 subPool, uint256 activeEscrow) = _getPoolAndEscrow(1);
        uint256 opRewards = _getOperatorRewards(1);
        uint256 accounted = escrow.totalNetworkStake(1) +
            opRewards +
            escrow.pendingStakerRewards(1, staker) +
            escrow.protocolAccruedFees() +
            escrow.bountyVaultBalance() +
            subPool +
            activeEscrow +
            escrow.freeTierPool(1) +
            escrow.workerVaultBalance(1, worker) +
            escrow.workerVaultBalance(1, laptopA) +
            escrow.workerVaultBalance(1, laptopB) +
            escrow.workerVaultBalance(1, referrerC);

        uint256 actualBal = usdt.balanceOf(address(escrow));
        assertLe(accounted, actualBal);
        assertLe(actualBal - accounted, 2);
        _assertGlobalInvariants(1);
    }

    function _getOperatorRewards(uint256 networkId) internal view returns (uint256 opRewards) {
        (
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            opRewards,
            ,
            ,
            ,
            ,
            ,
        ) = escrow.networks(networkId);
    }

    function _getPoolAndEscrow(uint256 networkId) internal view returns (uint256 subPool, uint256 activeEscrow) {
        (
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            ,
            activeEscrow,
            subPool,
            ,
            ,
            ,
        ) = escrow.networks(networkId);
    }

    function _assertGlobalInvariants(uint256 networkId) internal view {
        (uint256 subPool, uint256 activeEscrow) = _getPoolAndEscrow(networkId);
        assertLe(subPool + activeEscrow, escrow.maxEscrowCapacity(networkId));
        assertEq(escrow.expiredSubscriptionPool(networkId) + escrow.unexpiredSubscriptionPool(networkId), subPool);
    }

    function assertEq(uint256 a, uint256 b) internal pure {
        require(a == b, "Assertion failed: values not equal");
    }

    function assertLe(uint256 a, uint256 b) internal pure {
        require(a <= b, "Assertion failed: a > b");
    }

    function assertEq(address a, address b) internal pure {
        require(a == b, "Assertion failed: addresses not equal");
    }
}
