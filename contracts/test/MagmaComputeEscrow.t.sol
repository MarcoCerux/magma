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

        // End of Month: settle 9.00 USDt Breakage (40% Worker / 30% Staker / 27% Operator / 3% Protocol)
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

    function assertEq(uint256 a, uint256 b) internal pure {
        require(a == b, "Assertion failed: values not equal");
    }
}
