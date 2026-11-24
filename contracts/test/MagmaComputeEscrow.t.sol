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

    function assertEq(uint256 a, uint256 b) internal pure {
        require(a == b, "Assertion failed: values not equal");
    }

    function assertEq(address a, address b) internal pure {
        require(a == b, "Assertion failed: addresses not equal");
    }
}
