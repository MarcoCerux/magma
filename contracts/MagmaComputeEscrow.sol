// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/**
 * @title MagmaComputeEscrow
 * @notice Core settlement, Kaizen atomic task ("cottimo"), Trust Network delegated USDt staking,
 *         first-loss slashing, and Useful-Work Ecosystem Bounty Vault for Magma (magma.crypto) —
 *         the Compute & Trust Layer for Tether QVAC + WDK.
 *
 * @dev Designed to work natively with Tether WDK (@tetherto/wdk-wallet-evm) / Rust Alloy (BIP-39 compatible)
 *      and ERC-20 USDt (6 decimals). All staker reward and slashing accounting is O(1) using share-based math.
 */

interface IERC20 {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract MagmaComputeEscrow {
    // -------------------------------------------------------------------------
    // Constants & Immutable Configuration
    // -------------------------------------------------------------------------

    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant ACC_PRECISION = 1e18;

    /// @notice Default protocol fee in basis points (300 = 3.00%)
    uint16 public constant PROTOCOL_BPS = 300;

    /// @notice End-of-month Subscription Breakage split (40% Active Workers / 30% Stakers / 27% Operator H24 / 3% Protocol)
    uint16 public constant BREAKAGE_WORKER_BONUS_BPS = 4_000;
    uint16 public constant BREAKAGE_STAKER_BOOST_BPS = 3_000;
    uint16 public constant BREAKAGE_OPERATOR_STABILITY_BPS = 2_700;

    /// @notice Minimum operator self-bond ratio relative to total network stake (1500 = 15%)
    uint16 public constant MIN_SELF_BOND_RATIO_BPS = 1_500;

    /// @notice Max simultaneous active escrow relative to total stake (5000 = 50% => 2:1 over-collateralization)
    uint16 public constant MAX_ACTIVE_CAPACITY_BPS = 5_000;

    /// @notice Unbonding delay for delegated stakers and operators (prevents escaping slashing)
    uint256 public constant UNBONDING_PERIOD = 7 days;

    /// @notice Granularity of subscription expiry breakage buckets (1-day epochs)
    uint64 public constant SUBSCRIPTION_EPOCH_SECS = 1 days;

    /// @notice Freemium Pool (KZ-021b) hard bounds and split constants
    uint16 public constant MAX_FREE_TIER_ACTIVE_BPS = 1_000;   // Max 10% of commercial task revenue
    uint16 public constant MAX_FREE_TIER_BREAKAGE_BPS = 2_500; // Max 25% of expired subscription breakage
    uint16 public constant FREE_TIER_COMPUTE_SHARE_BPS = 7_000; // 70% verified Free CU / 30% conversion bonus
    uint256 public constant MAX_SETTLEMENT_WORKERS = 100;      // Gas/DoS cap per settlement batch

    IERC20 public immutable usdt;
    address public governance;
    address public pendingGovernance;
    address public protocolTreasury;

    uint256 private _locked = 1;

    // -------------------------------------------------------------------------
    // Enums & Structs
    // -------------------------------------------------------------------------

    enum TrustTier {
        Open,       // 0: Public workloads, open workers
        Verified,   // 1: Operator-vetted workers, SLA + stake backing
        Privacy     // 2: Audited/selected peers, strict privacy controls
    }

    enum TaskStatus {
        Open,       // Funded in escrow, waiting to be claimed
        Claimed,    // Locked by a specific worker with an active deadline
        Submitted,  // Result hash submitted by assigned worker before deadline
        Settled,    // Verified and paid (80/9/8/3 or network-configured split)
        Slashed,    // Fraud or SLA breach proven; requester compensated via slashing
        Cancelled   // Cancelled by requester while still Open
    }

    struct TrustNetwork {
        uint256 id;
        address operator;
        string name;
        TrustTier tier;
        bool active;
        uint16 workerBps;              // e.g. 8000 (80%)
        uint16 operatorBps;            // e.g. 900  (9%)
        uint16 stakerBps;              // e.g. 800  (8%)
        uint256 selfBond;              // Operator first-loss USDt stake
        uint256 delegatedStake;        // Total external stakers' USDt backing this network
        uint256 totalDelegatedShares;  // Active + unbonding shares (all exposed to slashing)
        uint256 activeDelegatedShares; // Only active shares earn staking rewards
        uint256 accRewardPerShare;     // Scaled by 1e18 (per active delegated share)
        uint256 operatorRewards;       // Claimable operator commission + self-bond yield
        uint256 activeEscrowVolume;    // Sum of rewards of non-settled active tasks
        uint256 subscriptionPool;      // Escrowed USDt from active user subscriptions & top-ups
        uint256 completedTasks;
        uint256 slashedTasks;
        uint256 commercialVolumeDay;   // Rolling daily organic client volume (for bounty auto-tapering)
        uint256 commercialVolumeDayTs;
    }

    /**
     * @notice Customizable subscription plan created by a Trust Network Operator.
     *         Allows networks to specialize (e.g. 10 USDt/month Chat & Code vs 250 USDt/month Heavy Batch/LoRA).
     *
     * @dev allowedWorkloadMask bits:
     *      bit 0 (1)  = InteractiveChat
     *      bit 1 (2)  = CodingAgent
     *      bit 2 (4)  = BatchInference
     *      bit 3 (8)  = LoraTraining
     *      bit 4 (16) = Multimodal
     */
    struct SubscriptionPlan {
        uint256 id;
        uint256 networkId;
        string name;
        uint256 priceUsdt;            // e.g. 10_000_000 (10 USDt) or 250_000_000 (250 USDt)
        uint64 billingPeriodSecs;     // e.g. 30 days
        uint64 includedComputeUnits;  // Fixed CU quota included in the period
        uint256 topUpPricePer1kCu;    // USDt per 1,000 extra CU (0 = top-up disabled)
        uint16 allowedWorkloadMask;   // Bitmask of permitted workload types
        uint64 minJobComputeUnits;    // Filters out small requests on heavy/specialized networks
        uint8 priorityTier;
        bool active;
    }

    struct UserSubscription {
        uint256 id;
        uint256 planId;
        uint256 networkId;
        address subscriber;
        uint64 startedAt;
        uint64 expiresAt;
        uint64 includedComputeUnits;
        uint64 topUpComputeUnits;
        uint256 totalPaidUsdt;
    }

    struct StakerPosition {
        uint256 shares;
        uint256 rewardDebt;
        uint256 pendingRewards;
    }

    struct UnbondingRequest {
        uint256 shares;
        uint256 unlockTime;
        bool claimed;
    }

    enum FundingSource {
        DirectClient,     // 0: Paid directly in escrow by client
        EcosystemBounty,  // 1: Paid from Ecosystem Bounty Vault (Useful-Work Bootstrapping)
        SubscriptionPool  // 2: Paid from Trust Network's recurring subscriptionPool
    }

    struct Task {
        uint256 id;
        uint256 networkId;
        address requester;
        address worker;
        bytes32 specHash;        // Hash of model, prompt/dataset pointer, verification parameters
        bytes32 resultHash;      // Hash of output artifact / LoRA weights submitted by worker
        uint256 rewardAmount;    // Total USDt escrowed (e.g. 10_000_000 for 10.00 USDt)
        uint64 leaseDuration;    // Max seconds allowed to complete once claimed
        uint64 deadline;         // Timestamp by which assigned worker must submit
        uint64 submittedAt;
        FundingSource fundingSource;
        TaskStatus status;
    }

    struct WorkerStats {
        uint256 completedTasks;
        uint256 abandonedTasks;
        uint256 slashedTasks;
    }

    struct BountyPolicy {
        uint256 dailyCap;                // Max USDt spent per UTC day in useful-work bounties
        uint256 minNetworkStake;         // Minimum total stake required for a Trust Network to receive bounties
        uint256 autoTaperVolumeLimit;    // If network's daily commercial volume >= limit, bounties pause
        uint256 spentToday;
        uint256 currentDay;
        address dispatcher;              // Authorized sponsor/scheduler dispatching useful-work jobs
    }

    struct FreeTierConfig {
        uint16 activeBps;                // 0..1000 (0..10% of commercial settled tasks)
        uint16 breakageBps;              // 0..2500 (0..25% of expired subscription breakage)
        uint64 minSettlementInterval;    // Per-network minimum interval between Free Tier settlements
        uint64 lastSettledAt;            // Last Free Tier settlement timestamp
    }

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------

    uint256 public nextNetworkId = 1;
    uint256 public nextTaskId = 1;
    uint256 public nextPlanId = 1;
    uint256 public nextSubscriptionId = 1;
    uint256 public protocolAccruedFees;
    uint256 public bountyVaultBalance;
    uint64 public minBreakageInterval;
    uint64 public globalMinFreeSettlementInterval;

    BountyPolicy public bountyPolicy;

    mapping(uint256 => TrustNetwork) public networks;
    mapping(uint256 => uint64) public lastBreakageAt;
    mapping(uint256 => mapping(address => bool)) public approvedWorkers;
    mapping(uint256 => mapping(address => StakerPosition)) public stakers;
    mapping(uint256 => mapping(address => UnbondingRequest[])) public unbondingRequests;
    mapping(uint256 => mapping(address => uint256)) public workerVaultBalance;
    mapping(uint256 => mapping(address => bool)) public workerAutoStake;
    mapping(uint256 => Task) public tasks;
    mapping(uint256 => SubscriptionPlan) public subscriptionPlans;
    mapping(uint256 => UserSubscription) public subscriptions;
    mapping(address => WorkerStats) public workerStats;

    /// @notice Remaining subscriptionPool USDt expiring at end of `expiryEpoch` (breakage-eligible only once block.timestamp >= expiryEpoch * SUBSCRIPTION_EPOCH_SECS)
    mapping(uint256 => mapping(uint64 => uint256)) public epochSubscriptionPool;
    mapping(uint256 => uint64[]) private _networkExpiryEpochs;
    mapping(uint256 => mapping(uint64 => bool)) private _epochEnqueued;
    mapping(uint256 => uint256) private _epochHeadIndex;
    mapping(uint256 => uint64) private _taskReturnEpoch;

    /// @notice Per-network Freemium Pool (KZ-021b): isolated commercial/breakage revenue reserve for Free-Tier workers
    mapping(uint256 => FreeTierConfig) public freeTierConfig;
    mapping(uint256 => uint256) public freeTierPool;

    // -------------------------------------------------------------------------
    // Custom Errors
    // -------------------------------------------------------------------------

    error BreakageIntervalNotElapsed();
    error InvalidFreeTierBps();
    error WorkerShareTooLow();
    error IntervalBelowGlobalMinimum();
    error InvalidFreeTierAmount();
    error EmptyEpochProofRoot();
    error FreeSettlementIntervalNotElapsed();
    error NoEligibleWorkers();
    error ArrayMismatch();
    error TooManyWorkers();
    error ZeroWorker();
    error NetworkInactive();
    error Reentrancy();
    error InvalidAmount();
    error InvalidConfig();
    error InvalidState();
    error Unauthorized();
    error TransferFailed();

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event GovernanceProposed(address indexed currentGovernance, address indexed pendingGovernance);
    event GovernanceTransferred(address indexed previousGovernance, address indexed newGovernance);
    event MinBreakageIntervalUpdated(uint64 interval);
    event GlobalMinFreeSettlementIntervalUpdated(uint64 interval);
    event FreeTierConfigured(
        uint256 indexed networkId,
        uint16 activeBps,
        uint16 breakageBps,
        uint64 minSettlementInterval
    );
    event FreeTierPoolFunded(uint256 indexed networkId, address indexed sponsor, uint256 amount);
    event FreeTierPoolSettled(
        uint256 indexed networkId,
        uint256 totalAmount,
        uint256 computePool,
        uint256 conversionPool,
        bytes32 epochProofRoot
    );

    event TrustNetworkRegistered(
        uint256 indexed networkId,
        address indexed operator,
        string name,
        TrustTier tier,
        uint256 selfBond,
        uint16 workerBps,
        uint16 operatorBps,
        uint16 stakerBps
    );
    event SelfBondAdded(uint256 indexed networkId, uint256 amount);
    event WorkerApprovalUpdated(uint256 indexed networkId, address indexed worker, bool approved);

    event StakeDelegated(uint256 indexed networkId, address indexed staker, uint256 amount, uint256 shares);
    event UnbondingRequested(uint256 indexed networkId, address indexed staker, uint256 requestIndex, uint256 shares, uint256 unlockTime);
    event UnbondingWithdrawn(uint256 indexed networkId, address indexed staker, uint256 requestIndex, uint256 amount);
    event StakerRewardsClaimed(uint256 indexed networkId, address indexed staker, uint256 amount);
    event OperatorRewardsClaimed(uint256 indexed networkId, address indexed operator, uint256 amount);

    event TaskCreated(uint256 indexed taskId, uint256 indexed networkId, address indexed requester, uint256 rewardAmount, FundingSource fundingSource);
    event TaskClaimed(uint256 indexed taskId, address indexed worker, uint64 deadline);
    event TaskExpired(uint256 indexed taskId, address indexed previousWorker);
    event TaskSubmitted(uint256 indexed taskId, address indexed worker, bytes32 resultHash);
    event TaskSettled(
        uint256 indexed taskId,
        uint256 indexed networkId,
        address indexed worker,
        uint256 workerPayout,
        uint256 operatorFee,
        uint256 stakerYield,
        uint256 protocolFee
    );
    event TaskCancelled(uint256 indexed taskId);
    event NetworkSlashed(
        uint256 indexed networkId,
        uint256 indexed taskId,
        uint256 selfBondSlashed,
        uint256 delegatedSlashed,
        address compensatedRecipient
    );

    event BountyFunded(address indexed sponsor, uint256 amount);
    event BountyPolicyUpdated(uint256 dailyCap, uint256 minNetworkStake, uint256 autoTaperVolumeLimit, address dispatcher);

    event SubscriptionPlanCreated(
        uint256 indexed planId,
        uint256 indexed networkId,
        string name,
        uint256 priceUsdt,
        uint64 billingPeriodSecs,
        uint64 includedComputeUnits,
        uint16 allowedWorkloadMask,
        uint64 minJobComputeUnits
    );
    event SubscriptionPlanStatusUpdated(uint256 indexed planId, bool active);
    event SubscriptionPurchased(
        uint256 indexed subscriptionId,
        uint256 indexed planId,
        uint256 indexed networkId,
        address subscriber,
        uint256 priceUsdt,
        uint64 expiresAt
    );
    event SubscriptionToppedUp(
        uint256 indexed subscriptionId,
        uint64 extraComputeUnits,
        uint256 costUsdt
    );
    event WorkerAutoStakeUpdated(uint256 indexed networkId, address indexed worker, bool enabled);
    event WorkerEarningsCredited(uint256 indexed networkId, address indexed worker, uint256 amount, bool autoStaked);
    event WorkerEarningsRedeemed(uint256 indexed networkId, address indexed worker, uint256 amount);
    event WorkerEarningsRestaked(uint256 indexed networkId, address indexed worker, uint256 amount, uint256 shares);
    event EpochBreakageSettled(
        uint256 indexed networkId,
        uint256 breakageAmount,
        uint256 workerBonusPool,
        uint256 stakerBoost,
        uint256 operatorStability,
        uint256 protocolFee
    );

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------

    modifier nonReentrant() {
        _lock();
        _;
        _unlock();
    }

    modifier onlyGovernance() {
        _checkGovernance();
        _;
    }

    modifier onlyOperator(uint256 networkId) {
        _checkOperator(networkId);
        _;
    }

    function _lock() internal {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
    }

    function _unlock() internal {
        _locked = 1;
    }

    function _checkGovernance() internal view {
        require(msg.sender == governance, "Only governance");
    }

    function _checkOperator(uint256 networkId) internal view {
        require(networks[networkId].operator == msg.sender, "Only network operator");
    }

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(address usdtToken, address treasury) {
        require(usdtToken != address(0) && treasury != address(0), "Zero address");
        usdt = IERC20(usdtToken);
        governance = msg.sender;
        protocolTreasury = treasury;
    }

    // -------------------------------------------------------------------------
    // 1. Trust Network Management (Trusted Advisors)
    // -------------------------------------------------------------------------

    /**
     * @notice Register a new Trust Network by depositing the operator's first-loss self-bond in USDt.
     * @dev Example split for Verified tier: workerBps=8000 (80%), operatorBps=900 (9%), stakerBps=800 (8%),
     *      plus fixed PROTOCOL_BPS=300 (3%) => total 10000 (100%).
     */
    function registerTrustNetwork(
        string calldata name,
        TrustTier tier,
        uint16 workerBps,
        uint16 operatorBps,
        uint16 stakerBps,
        uint256 initialSelfBond
    ) external nonReentrant returns (uint256 networkId) {
        require(initialSelfBond > 0, "Self-bond required");
        require(
            uint256(workerBps) + uint256(operatorBps) + uint256(stakerBps) + uint256(PROTOCOL_BPS) == BPS_DENOMINATOR,
            "Fee split must sum to 100%"
        );
        require(workerBps >= 5_000, "Worker share too low");

        _safeTransferFrom(msg.sender, address(this), initialSelfBond);

        networkId = nextNetworkId++;
        TrustNetwork storage net = networks[networkId];
        net.id = networkId;
        net.operator = msg.sender;
        net.name = name;
        net.tier = tier;
        net.active = true;
        net.workerBps = workerBps;
        net.operatorBps = operatorBps;
        net.stakerBps = stakerBps;
        net.selfBond = initialSelfBond;

        emit TrustNetworkRegistered(
            networkId,
            msg.sender,
            name,
            tier,
            initialSelfBond,
            workerBps,
            operatorBps,
            stakerBps
        );
    }

    function addSelfBond(uint256 networkId, uint256 amount) external nonReentrant onlyOperator(networkId) {
        require(amount > 0, "Zero amount");
        _safeTransferFrom(msg.sender, address(this), amount);
        networks[networkId].selfBond += amount;
        emit SelfBondAdded(networkId, amount);
    }

    function setWorkerApproval(
        uint256 networkId,
        address worker,
        bool approved
    ) external onlyOperator(networkId) {
        require(worker != address(0), "Zero worker");
        approvedWorkers[networkId][worker] = approved;
        emit WorkerApprovalUpdated(networkId, worker, approved);
    }

    function totalNetworkStake(uint256 networkId) public view returns (uint256) {
        TrustNetwork storage net = networks[networkId];
        return net.selfBond + net.delegatedStake;
    }

    function maxEscrowCapacity(uint256 networkId) public view returns (uint256) {
        return (totalNetworkStake(networkId) * MAX_ACTIVE_CAPACITY_BPS) / BPS_DENOMINATOR;
    }

    // -------------------------------------------------------------------------
    // 2. Delegated USDt Staking (Real Yield + Second-Loss Collateral)
    // -------------------------------------------------------------------------

    function delegateStake(uint256 networkId, uint256 amount) external nonReentrant {
        if (!networks[networkId].active) revert NetworkInactive();
        if (amount == 0) revert InvalidAmount();
        _safeTransferFrom(msg.sender, address(this), amount);
        _delegateInternal(networkId, msg.sender, amount);
    }

    function requestUnbonding(uint256 networkId, uint256 shares) external nonReentrant {
        TrustNetwork storage net = networks[networkId];
        StakerPosition storage pos = stakers[networkId][msg.sender];
        require(shares > 0 && shares <= pos.shares, "Invalid shares");

        // Ensure remaining active (non-unbonding) collateral still covers 2:1 of all active liabilities
        uint256 remainingActiveShares = net.activeDelegatedShares - shares;
        uint256 remainingActiveDelegated = net.totalDelegatedShares > 0
            ? (net.delegatedStake * remainingActiveShares) / net.totalDelegatedShares
            : 0;
        uint256 remainingActiveCapacity = ((net.selfBond + remainingActiveDelegated) * MAX_ACTIVE_CAPACITY_BPS) /
            BPS_DENOMINATOR;
        require(
            remainingActiveCapacity >= net.activeEscrowVolume + net.subscriptionPool,
            "Network capacity locked by active liabilities"
        );

        _harvestStakerToPending(net, pos);

        pos.shares -= shares;
        net.activeDelegatedShares -= shares;
        pos.rewardDebt = (pos.shares * net.accRewardPerShare) / ACC_PRECISION;

        uint256 unlockTime = block.timestamp + UNBONDING_PERIOD;
        unbondingRequests[networkId][msg.sender].push(
            UnbondingRequest({shares: shares, unlockTime: unlockTime, claimed: false})
        );

        emit UnbondingRequested(
            networkId,
            msg.sender,
            unbondingRequests[networkId][msg.sender].length - 1,
            shares,
            unlockTime
        );
    }

    function withdrawUnbonded(uint256 networkId, uint256 requestIndex) external nonReentrant {
        TrustNetwork storage net = networks[networkId];
        UnbondingRequest storage req = unbondingRequests[networkId][msg.sender][requestIndex];
        require(!req.claimed, "Already withdrawn");
        require(block.timestamp >= req.unlockTime, "Still unbonding");

        // Shares remain exposed to slashing during unbonding and are valued at withdrawal time
        uint256 amount = (req.shares * net.delegatedStake) / net.totalDelegatedShares;
        require(
            ((net.selfBond + net.delegatedStake - amount) * MAX_ACTIVE_CAPACITY_BPS) / BPS_DENOMINATOR >=
                net.activeEscrowVolume + net.subscriptionPool,
            "Network capacity locked by active liabilities"
        );

        req.claimed = true;
        net.totalDelegatedShares -= req.shares;
        net.delegatedStake -= amount;

        _safeTransfer(msg.sender, amount);
        emit UnbondingWithdrawn(networkId, msg.sender, requestIndex, amount);
    }

    function claimStakerRewards(uint256 networkId) external nonReentrant {
        TrustNetwork storage net = networks[networkId];
        StakerPosition storage pos = stakers[networkId][msg.sender];

        _harvestStakerToPending(net, pos);
        uint256 payout = pos.pendingRewards;
        require(payout > 0, "No rewards");

        pos.pendingRewards = 0;
        pos.rewardDebt = (pos.shares * net.accRewardPerShare) / ACC_PRECISION;

        _safeTransfer(msg.sender, payout);
        emit StakerRewardsClaimed(networkId, msg.sender, payout);
    }

    function claimOperatorRewards(uint256 networkId) external nonReentrant onlyOperator(networkId) {
        TrustNetwork storage net = networks[networkId];
        uint256 payout = net.operatorRewards;
        require(payout > 0, "No operator rewards");
        net.operatorRewards = 0;

        _safeTransfer(msg.sender, payout);
        emit OperatorRewardsClaimed(networkId, msg.sender, payout);
    }

    function pendingStakerRewards(uint256 networkId, address staker) external view returns (uint256) {
        TrustNetwork storage net = networks[networkId];
        StakerPosition storage pos = stakers[networkId][staker];
        uint256 accumulated = (pos.shares * net.accRewardPerShare) / ACC_PRECISION;
        uint256 delta = accumulated > pos.rewardDebt ? accumulated - pos.rewardDebt : 0;
        return pos.pendingRewards + delta;
    }

    // -------------------------------------------------------------------------
    // 3. Kaizen Atomic Task ("Cottimo") Lifecycle
    // -------------------------------------------------------------------------

    function createTask(
        uint256 networkId,
        bytes32 specHash,
        uint256 rewardAmount,
        uint64 leaseDuration
    ) external nonReentrant returns (uint256 taskId) {
        _safeTransferFrom(msg.sender, address(this), rewardAmount);
        taskId = _createTaskInternal(networkId, msg.sender, specHash, rewardAmount, leaseDuration, FundingSource.DirectClient);
    }

    function cancelOpenTask(uint256 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Open, "Task not open");
        if (t.fundingSource == FundingSource.EcosystemBounty) {
            require(msg.sender == bountyPolicy.dispatcher || msg.sender == governance, "Only bounty dispatcher");
        } else if (t.fundingSource == FundingSource.SubscriptionPool) {
            require(msg.sender == networks[t.networkId].operator, "Only network operator");
        } else {
            require(msg.sender == t.requester, "Only requester");
        }

        t.status = TaskStatus.Cancelled;
        networks[t.networkId].activeEscrowVolume -= t.rewardAmount;

        if (t.fundingSource == FundingSource.EcosystemBounty) {
            bountyVaultBalance += t.rewardAmount;
        } else if (t.fundingSource == FundingSource.SubscriptionPool) {
            networks[t.networkId].subscriptionPool += t.rewardAmount;
            _creditEpochBucket(t.networkId, _taskReturnEpoch[taskId], t.rewardAmount);
        } else {
            _safeTransfer(t.requester, t.rewardAmount);
        }
        emit TaskCancelled(taskId);
    }

    /**
     * @notice A worker explicitly claims ownership of an Open task (after local Pre-Flight + HITL check).
     */
    function claimTask(uint256 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Open, "Task not open");

        TrustNetwork storage net = networks[t.networkId];
        if (net.tier != TrustTier.Open) {
            require(approvedWorkers[t.networkId][msg.sender], "Worker not vetted for this Trust Network");
        }

        t.worker = msg.sender;
        t.status = TaskStatus.Claimed;
        t.deadline = uint64(block.timestamp) + t.leaseDuration;

        emit TaskClaimed(taskId, msg.sender, t.deadline);
    }

    /**
     * @notice Submit completed work. Enforces Kaizen atomicity: ONLY the assigned worker, ONLY before deadline.
     */
    function submitResult(uint256 taskId, bytes32 resultHash) external nonReentrant {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Claimed, "Task not claimed");
        require(msg.sender == t.worker, "Unsolicited work rejected");
        require(block.timestamp <= t.deadline, "Lease expired");
        require(resultHash != bytes32(0), "Empty result hash");

        t.resultHash = resultHash;
        t.submittedAt = uint64(block.timestamp);
        t.status = TaskStatus.Submitted;

        emit TaskSubmitted(taskId, msg.sender, resultHash);
    }

    /**
     * @notice Reclaim a task whose assigned worker failed to complete before the deadline.
     *         The abandoning worker receives 0 USDt and records an abandoned task penalty.
     */
    function reclaimExpiredTask(uint256 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Claimed, "Task not claimed");
        require(block.timestamp > t.deadline, "Lease still active");

        address failedWorker = t.worker;
        workerStats[failedWorker].abandonedTasks += 1;

        t.worker = address(0);
        t.deadline = 0;
        t.status = TaskStatus.Open;

        emit TaskExpired(taskId, failedWorker);
    }

    /**
     * @notice Trust Network Operator verifies the completed cottimo and triggers atomic payout split.
     */
    function verifyAndSettle(uint256 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        _verifyAndSettleInternal(taskId, t.rewardAmount);
    }

    /**
     * @notice Pro-rata settlement for Subscription-funded sessions: settles ONLY the fraction of USDt
     *         corresponding to actual Compute Units executed (e.g. 100 CU / 10,000 CU = 0.10 USDt),
     *         returning unused session escrow directly to the Trust Network's `subscriptionPool`.
     */
    function verifyAndSettleProRata(uint256 taskId, uint256 actualRewardUsed) external nonReentrant {
        Task storage t = tasks[taskId];
        require(t.fundingSource == FundingSource.SubscriptionPool, "Pro-rata only for subscription tasks");
        require(actualRewardUsed > 0 && actualRewardUsed <= t.rewardAmount, "Invalid pro-rata amount");
        _verifyAndSettleInternal(taskId, actualRewardUsed);
    }

    function _verifyAndSettleInternal(uint256 taskId, uint256 settledReward) internal {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Submitted, "Task not submitted");

        TrustNetwork storage net = networks[t.networkId];
        require(msg.sender == net.operator, "Only network operator can verify");

        uint256 unusedEscrow = t.rewardAmount - settledReward;
        t.status = TaskStatus.Settled;
        net.activeEscrowVolume -= t.rewardAmount;
        if (unusedEscrow > 0 && t.fundingSource == FundingSource.SubscriptionPool) {
            net.subscriptionPool += unusedEscrow;
            _creditEpochBucket(t.networkId, _taskReturnEpoch[taskId], unusedEscrow);
        }
        net.completedTasks += 1;
        workerStats[t.worker].completedTasks += 1;

        // Track daily commercial volume for Bounty Vault auto-tapering (DirectClient + SubscriptionPool)
        if (t.fundingSource != FundingSource.EcosystemBounty) {
            uint256 today = block.timestamp / 1 days;
            if (net.commercialVolumeDayTs != today) {
                net.commercialVolumeDayTs = today;
                net.commercialVolumeDay = 0;
            }
            net.commercialVolumeDay += settledReward;
        }

        // Exact split (e.g. 80% Worker / 9% Operator / 8% Stakers / 3% Protocol), with optional Freemium Pool carve-out
        uint256 workerPayout;
        uint256 operatorFee;
        uint256 stakerYield;
        uint256 protocolFee;
        uint16 freeActiveBps = t.fundingSource != FundingSource.EcosystemBounty
            ? freeTierConfig[t.networkId].activeBps
            : 0;

        if (freeActiveBps == 0) {
            workerPayout = (settledReward * net.workerBps) / BPS_DENOMINATOR;
            operatorFee = (settledReward * net.operatorBps) / BPS_DENOMINATOR;
            stakerYield = (settledReward * net.stakerBps) / BPS_DENOMINATOR;
            protocolFee = settledReward - workerPayout - operatorFee - stakerYield;
        } else {
            protocolFee = (settledReward * PROTOCOL_BPS) / BPS_DENOMINATOR;
            uint256 freeTierAlloc = (settledReward * freeActiveBps) / BPS_DENOMINATOR;
            uint256 distributable = settledReward - protocolFee - freeTierAlloc;
            uint256 netBps = BPS_DENOMINATOR - PROTOCOL_BPS;
            workerPayout = (distributable * net.workerBps) / netBps;
            operatorFee = (distributable * net.operatorBps) / netBps;
            stakerYield = (distributable * net.stakerBps) / netBps;
            protocolFee += distributable - workerPayout - operatorFee - stakerYield;
            if (freeTierAlloc > 0) {
                freeTierPool[t.networkId] += freeTierAlloc;
            }
        }

        // 1. Credit Worker Vault (redeemable on-demand, or auto-staked into Trust Network if enabled)
        _creditWorkerOrAutoStake(t.networkId, t.worker, workerPayout);

        // 2. Credit Operator commission
        net.operatorRewards += operatorFee;

        // 3. Distribute Staker Real Yield pro-rata between Operator self-bond and Active Delegated Stakers
        _distributeStakerYield(net, stakerYield);

        // 4. Accrue protocol fee
        protocolAccruedFees += protocolFee;

        emit TaskSettled(
            taskId,
            t.networkId,
            t.worker,
            workerPayout,
            operatorFee,
            stakerYield,
            protocolFee
        );
    }

    // -------------------------------------------------------------------------
    // 3b. Worker Vault: On-Demand Redeem & Automatic Staking Flywheel
    // -------------------------------------------------------------------------

    function setWorkerAutoStake(uint256 networkId, bool enabled) external {
        require(networks[networkId].active, "Network inactive");
        workerAutoStake[networkId][msg.sender] = enabled;
        emit WorkerAutoStakeUpdated(networkId, msg.sender, enabled);
    }

    /**
     * @notice Worker redeems accumulated USDt earnings to their WDK wallet in a single tx.
     */
    function redeemWorkerEarnings(uint256 networkId) external nonReentrant {
        uint256 amount = workerVaultBalance[networkId][msg.sender];
        require(amount > 0, "Nothing to redeem");
        workerVaultBalance[networkId][msg.sender] = 0;
        _safeTransfer(msg.sender, amount);
        emit WorkerEarningsRedeemed(networkId, msg.sender, amount);
    }

    /**
     * @notice Worker converts accumulated vault earnings into Delegated USDt Stake on the Trust Network
     *         to start earning Real Yield without withdrawing.
     */
    function restakeWorkerEarnings(uint256 networkId, uint256 amount) external nonReentrant {
        require(amount > 0, "Zero amount");
        uint256 available = workerVaultBalance[networkId][msg.sender];
        require(available >= amount, "Insufficient worker vault balance");

        workerVaultBalance[networkId][msg.sender] = available - amount;
        uint256 shares = _delegateInternal(networkId, msg.sender, amount);
        emit WorkerEarningsRestaked(networkId, msg.sender, amount, shares);
    }

    /**
     * @notice End-of-month Subscription Breakage settlement:
     *         40% Active Worker Loyalty Bonus (pro-rata to CU worked)
     *         30% Staker Pool Real-Yield Boost
     *         27% Operator H24 Stability Reserve
     *          3% Protocol Fee
     */
    function settleEpochBreakage(
        uint256 networkId,
        uint256 breakageAmount,
        address[] calldata activeWorkers,
        uint256[] calldata cuWeights
    ) external nonReentrant onlyOperator(networkId) {
        TrustNetwork storage net = networks[networkId];
        require(breakageAmount > 0 && breakageAmount <= net.subscriptionPool, "Invalid breakage amount");
        require(activeWorkers.length == cuWeights.length, "Array mismatch");

        uint256 expiredAvailable = expiredSubscriptionPool(networkId);
        require(breakageAmount <= expiredAvailable, "Exceeds expired subscription breakage");

        if (minBreakageInterval > 0 && lastBreakageAt[networkId] > 0) {
            if (block.timestamp < uint256(lastBreakageAt[networkId]) + uint256(minBreakageInterval)) {
                revert BreakageIntervalNotElapsed();
            }
        }
        lastBreakageAt[networkId] = uint64(block.timestamp);

        _debitExpiredBuckets(networkId, breakageAmount);
        net.subscriptionPool -= breakageAmount;

        uint256 workerBonusPool;
        uint256 stakerBoost;
        uint256 operatorStability;
        uint256 protocolFee;
        uint16 freeBreakageBps = freeTierConfig[networkId].breakageBps;

        if (freeBreakageBps == 0) {
            workerBonusPool = (breakageAmount * BREAKAGE_WORKER_BONUS_BPS) / BPS_DENOMINATOR;
            stakerBoost = (breakageAmount * BREAKAGE_STAKER_BOOST_BPS) / BPS_DENOMINATOR;
            operatorStability = (breakageAmount * BREAKAGE_OPERATOR_STABILITY_BPS) / BPS_DENOMINATOR;
            protocolFee = breakageAmount - workerBonusPool - stakerBoost - operatorStability;
        } else {
            protocolFee = (breakageAmount * PROTOCOL_BPS) / BPS_DENOMINATOR;
            uint256 freeTierAlloc = (breakageAmount * freeBreakageBps) / BPS_DENOMINATOR;
            uint256 distributable = breakageAmount - protocolFee - freeTierAlloc;
            uint256 netBps = BPS_DENOMINATOR - PROTOCOL_BPS;
            workerBonusPool = (distributable * BREAKAGE_WORKER_BONUS_BPS) / netBps;
            stakerBoost = (distributable * BREAKAGE_STAKER_BOOST_BPS) / netBps;
            operatorStability = (distributable * BREAKAGE_OPERATOR_STABILITY_BPS) / netBps;
            protocolFee += distributable - workerBonusPool - stakerBoost - operatorStability;
            if (freeTierAlloc > 0) {
                freeTierPool[networkId] += freeTierAlloc;
            }
        }

        uint256 totalWeight = _distributeProRataToWorkers(networkId, workerBonusPool, activeWorkers, cuWeights);
        if (totalWeight == 0) {
            // If no active workers ran during the epoch, redirect to staker stability boost
            stakerBoost += workerBonusPool;
            workerBonusPool = 0;
        }

        _distributeStakerYield(net, stakerBoost);
        net.operatorRewards += operatorStability;
        protocolAccruedFees += protocolFee;

        emit EpochBreakageSettled(
            networkId,
            breakageAmount,
            workerBonusPool,
            stakerBoost,
            operatorStability,
            protocolFee
        );
    }

    /**
     * @notice First-Loss Slashing Cascade when a Trust Network approves fraudulent work or breaches SLA.
     *         Slashes operator self-bond FIRST, and delegated stakers only if damage exceeds self-bond.
     */
    function slashForFraud(uint256 taskId, uint256 extraPenalty) external nonReentrant onlyGovernance {
        Task storage t = tasks[taskId];
        require(t.status == TaskStatus.Submitted || t.status == TaskStatus.Settled, "Cannot slash task");

        bool wasSettled = (t.status == TaskStatus.Settled);
        TrustNetwork storage net = networks[t.networkId];
        uint256 refundFromEscrow = 0;
        if (!wasSettled) {
            net.activeEscrowVolume -= t.rewardAmount;
            refundFromEscrow = t.rewardAmount;
        }

        t.status = TaskStatus.Slashed;
        net.slashedTasks += 1;
        if (t.worker != address(0)) {
            workerStats[t.worker].slashedTasks += 1;
        }

        uint256 slashRequired = wasSettled ? t.rewardAmount + extraPenalty : extraPenalty;

        uint256 selfBondSlashed = slashRequired <= net.selfBond ? slashRequired : net.selfBond;
        net.selfBond -= selfBondSlashed;

        uint256 remainingSlash = slashRequired - selfBondSlashed;
        uint256 delegatedSlashed = remainingSlash <= net.delegatedStake ? remainingSlash : net.delegatedStake;
        net.delegatedStake -= delegatedSlashed;

        uint256 totalCompensation = refundFromEscrow + selfBondSlashed + delegatedSlashed;
        if (totalCompensation > 0) {
            if (t.fundingSource == FundingSource.EcosystemBounty) {
                bountyVaultBalance += totalCompensation;
            } else if (t.fundingSource == FundingSource.SubscriptionPool) {
                net.subscriptionPool += totalCompensation;
                uint64 compEpoch = _taskReturnEpoch[taskId];
                uint64 minSafeEpoch = _expiryEpochFor(uint64(block.timestamp) + 30 days);
                if (compEpoch < minSafeEpoch) {
                    compEpoch = minSafeEpoch;
                }
                _creditEpochBucket(t.networkId, compEpoch, totalCompensation);
            } else {
                _safeTransfer(t.requester, totalCompensation);
            }
        }

        emit NetworkSlashed(t.networkId, taskId, selfBondSlashed, delegatedSlashed, t.requester);
    }

    // -------------------------------------------------------------------------
    // 4. Ecosystem Bounty Vault (Useful-Work Bootstrapping + Auto-Tapering)
    // -------------------------------------------------------------------------

    function fundBountyVault(uint256 amount) external nonReentrant {
        if (amount == 0) revert InvalidAmount();
        _safeTransferFrom(msg.sender, address(this), amount);
        bountyVaultBalance += amount;
        emit BountyFunded(msg.sender, amount);
    }

    function configureBountyPolicy(
        uint256 dailyCap,
        uint256 minNetworkStake,
        uint256 autoTaperVolumeLimit,
        address dispatcher
    ) external onlyGovernance {
        if (dispatcher == address(0)) revert InvalidConfig();
        bountyPolicy.dailyCap = dailyCap;
        bountyPolicy.minNetworkStake = minNetworkStake;
        bountyPolicy.autoTaperVolumeLimit = autoTaperVolumeLimit;
        bountyPolicy.dispatcher = dispatcher;
        emit BountyPolicyUpdated(dailyCap, minNetworkStake, autoTaperVolumeLimit, dispatcher);
    }

    /**
     * @notice Dispatches a real useful-work bounty task (e.g. QVAC Genesis synthetic data, LoRA training,
     *         or readiness benchmark) to an eligible Trust Network. Automatically stops if the network
     *         already reaches sufficient organic commercial demand (auto-tapering).
     */
    function dispatchBountyTask(
        uint256 networkId,
        bytes32 specHash,
        uint256 rewardAmount,
        uint64 leaseDuration
    ) external nonReentrant returns (uint256 taskId) {
        if (msg.sender != bountyPolicy.dispatcher) revert Unauthorized();
        if (bountyVaultBalance < rewardAmount) revert InvalidAmount();

        TrustNetwork storage net = networks[networkId];
        if (totalNetworkStake(networkId) < bountyPolicy.minNetworkStake) revert InvalidState();

        uint256 today = block.timestamp / 1 days;
        if (bountyPolicy.currentDay != today) {
            bountyPolicy.currentDay = today;
            bountyPolicy.spentToday = 0;
        }
        if (bountyPolicy.spentToday + rewardAmount > bountyPolicy.dailyCap) revert InvalidAmount();

        // Auto-tapering check: pause bounties if organic commercial volume already sustains this network
        if (bountyPolicy.autoTaperVolumeLimit > 0 && net.commercialVolumeDayTs == today) {
            if (net.commercialVolumeDay >= bountyPolicy.autoTaperVolumeLimit) revert InvalidState();
        }

        bountyVaultBalance -= rewardAmount;
        bountyPolicy.spentToday += rewardAmount;

        taskId = _createTaskInternal(networkId, address(this), specHash, rewardAmount, leaseDuration, FundingSource.EcosystemBounty);
    }

    // -------------------------------------------------------------------------
    // 5. Flexible Trust Network Subscriptions (Network Specialization)
    // -------------------------------------------------------------------------

    /**
     * @notice Allows a Trust Network Operator to define any custom subscription plan
     *         (e.g. 10 USDt/month interactive Chat+Code, or 250 USDt/month Heavy Batch/LoRA only).
     */
    function createSubscriptionPlan(
        uint256 networkId,
        string calldata name,
        uint256 priceUsdt,
        uint64 billingPeriodSecs,
        uint64 includedComputeUnits,
        uint256 topUpPricePer1kCu,
        uint16 allowedWorkloadMask,
        uint64 minJobComputeUnits,
        uint8 priorityTier
    ) external onlyOperator(networkId) returns (uint256 planId) {
        if (!networks[networkId].active) revert NetworkInactive();
        if (
            priceUsdt == 0 ||
            billingPeriodSecs < 1 days ||
            billingPeriodSecs > 365 days ||
            includedComputeUnits == 0 ||
            allowedWorkloadMask == 0
        ) revert InvalidConfig();

        planId = nextPlanId++;
        subscriptionPlans[planId] = SubscriptionPlan({
            id: planId,
            networkId: networkId,
            name: name,
            priceUsdt: priceUsdt,
            billingPeriodSecs: billingPeriodSecs,
            includedComputeUnits: includedComputeUnits,
            topUpPricePer1kCu: topUpPricePer1kCu,
            allowedWorkloadMask: allowedWorkloadMask,
            minJobComputeUnits: minJobComputeUnits,
            priorityTier: priorityTier,
            active: true
        });

        emit SubscriptionPlanCreated(
            planId,
            networkId,
            name,
            priceUsdt,
            billingPeriodSecs,
            includedComputeUnits,
            allowedWorkloadMask,
            minJobComputeUnits
        );
    }

    function setSubscriptionPlanActive(uint256 planId, bool active) external {
        SubscriptionPlan storage plan = subscriptionPlans[planId];
        if (plan.id == 0) revert InvalidState();
        _checkOperator(plan.networkId);
        plan.active = active;
        emit SubscriptionPlanStatusUpdated(planId, active);
    }

    /**
     * @notice User purchases a Trust Network subscription pass in USDt.
     *         Funds go into the network's subscriptionPool and remunerate the network
     *         via verified Kaizen tasks / service blocks (including natural breakage).
     */
    function subscribe(uint256 planId) external nonReentrant returns (uint256 subscriptionId) {
        SubscriptionPlan storage plan = subscriptionPlans[planId];
        if (!plan.active) revert InvalidState();

        TrustNetwork storage net = networks[plan.networkId];
        if (!net.active) revert NetworkInactive();
        require(
            net.subscriptionPool + net.activeEscrowVolume + plan.priceUsdt <= maxEscrowCapacity(plan.networkId),
            "Exceeds Trust Network collateral capacity"
        );

        _safeTransferFrom(msg.sender, address(this), plan.priceUsdt);
        net.subscriptionPool += plan.priceUsdt;

        subscriptionId = nextSubscriptionId++;
        uint64 startTs = uint64(block.timestamp);
        uint64 expiryTs = startTs + plan.billingPeriodSecs;

        _creditEpochBucket(plan.networkId, _expiryEpochFor(expiryTs), plan.priceUsdt);

        subscriptions[subscriptionId] = UserSubscription({
            id: subscriptionId,
            planId: planId,
            networkId: plan.networkId,
            subscriber: msg.sender,
            startedAt: startTs,
            expiresAt: expiryTs,
            includedComputeUnits: plan.includedComputeUnits,
            topUpComputeUnits: 0,
            totalPaidUsdt: plan.priceUsdt
        });

        emit SubscriptionPurchased(subscriptionId, planId, plan.networkId, msg.sender, plan.priceUsdt, expiryTs);
    }

    /**
     * @notice Adds pay-as-you-go extra Compute Units to an active subscription.
     */
    function topUpSubscription(uint256 subscriptionId, uint64 extraComputeUnits) external nonReentrant {
        UserSubscription storage sub = subscriptions[subscriptionId];
        if (sub.id == 0 || block.timestamp > sub.expiresAt) revert InvalidState();
        if (msg.sender != sub.subscriber) revert Unauthorized();
        if (extraComputeUnits == 0) revert InvalidAmount();

        SubscriptionPlan storage plan = subscriptionPlans[sub.planId];
        if (plan.topUpPricePer1kCu == 0) revert InvalidConfig();

        uint256 costUsdt = (uint256(extraComputeUnits) * plan.topUpPricePer1kCu + 999) / 1_000;
        TrustNetwork storage net = networks[sub.networkId];
        require(
            net.subscriptionPool + net.activeEscrowVolume + costUsdt <= maxEscrowCapacity(sub.networkId),
            "Exceeds Trust Network collateral capacity"
        );

        _safeTransferFrom(msg.sender, address(this), costUsdt);

        net.subscriptionPool += costUsdt;
        _creditEpochBucket(sub.networkId, _expiryEpochFor(sub.expiresAt), costUsdt);
        sub.topUpComputeUnits += extraComputeUnits;
        sub.totalPaidUsdt += costUsdt;

        emit SubscriptionToppedUp(subscriptionId, extraComputeUnits, costUsdt);
    }

    /**
     * @notice Trust Network Operator dispatches a Kaizen task or Service Block funded from its
     *         subscriptionPool (so subscription fees & breakage flow transparently through the
     *         exact 80/9/8/3% worker/operator/staker/protocol split on verified completion).
     */
    function dispatchSubscriptionTask(
        uint256 networkId,
        bytes32 specHash,
        uint256 rewardAmount,
        uint64 leaseDuration
    ) external nonReentrant onlyOperator(networkId) returns (uint256 taskId) {
        TrustNetwork storage net = networks[networkId];
        if (rewardAmount == 0 || net.subscriptionPool < rewardAmount) revert InvalidAmount();

        uint64 returnEpoch = _debitEpochBucketsFifo(networkId, rewardAmount);
        net.subscriptionPool -= rewardAmount;
        taskId = _createTaskInternal(networkId, address(this), specHash, rewardAmount, leaseDuration, FundingSource.SubscriptionPool);
        _taskReturnEpoch[taskId] = returnEpoch;
    }

    /**
     * @notice Returns the total subscriptionPool USDt belonging to already-expired subscription epochs
     *         (i.e. the strict upper bound eligible for `settleEpochBreakage`).
     */
    function expiredSubscriptionPool(uint256 networkId) public view returns (uint256 expired) {
        uint64[] storage epochs = _networkExpiryEpochs[networkId];
        uint256 head = _epochHeadIndex[networkId];
        uint256 len = epochs.length;
        for (uint256 i = head; i < len; i++) {
            uint64 ep = epochs[i];
            if (block.timestamp < uint256(ep) * SUBSCRIPTION_EPOCH_SECS) {
                break;
            }
            expired += epochSubscriptionPool[networkId][ep];
        }
        uint256 totalPool = networks[networkId].subscriptionPool;
        if (expired > totalPool) {
            expired = totalPool;
        }
    }

    /**
     * @notice Returns the total subscriptionPool USDt still locked for active (unexpired) subscriptions.
     */
    function unexpiredSubscriptionPool(uint256 networkId) external view returns (uint256) {
        uint256 totalPool = networks[networkId].subscriptionPool;
        uint256 expired = expiredSubscriptionPool(networkId);
        return totalPool - expired;
    }

    // -------------------------------------------------------------------------
    // 5b. Per-Network Freemium Pool (KZ-021b — Option A+)
    // -------------------------------------------------------------------------

    function configureFreeTier(
        uint256 networkId,
        uint16 activeBps,
        uint16 breakageBps,
        uint64 minSettlementInterval
    ) external onlyOperator(networkId) {
        TrustNetwork storage net = networks[networkId];
        if (!net.active) revert NetworkInactive();
        if (activeBps > MAX_FREE_TIER_ACTIVE_BPS || breakageBps > MAX_FREE_TIER_BREAKAGE_BPS) {
            revert InvalidFreeTierBps();
        }
        uint256 netBps = BPS_DENOMINATOR - PROTOCOL_BPS;
        if ((uint256(net.workerBps) * (netBps - activeBps)) / netBps < 5_000) {
            revert WorkerShareTooLow();
        }
        if (minSettlementInterval < globalMinFreeSettlementInterval) {
            revert IntervalBelowGlobalMinimum();
        }

        FreeTierConfig storage cfg = freeTierConfig[networkId];
        cfg.activeBps = activeBps;
        cfg.breakageBps = breakageBps;
        cfg.minSettlementInterval = minSettlementInterval;

        emit FreeTierConfigured(networkId, activeBps, breakageBps, minSettlementInterval);
    }

    function fundFreeTierPool(uint256 networkId, uint256 amount) external nonReentrant {
        if (!networks[networkId].active) revert NetworkInactive();
        if (amount == 0) revert InvalidFreeTierAmount();
        _safeTransferFrom(msg.sender, address(this), amount);
        freeTierPool[networkId] += amount;
        emit FreeTierPoolFunded(networkId, msg.sender, amount);
    }

    function settleFreeTierPool(
        uint256 networkId,
        uint256 amount,
        address[] calldata computeWorkers,
        uint256[] calldata computeWeights,
        address[] calldata conversionWorkers,
        uint256[] calldata conversionWeights,
        bytes32 epochProofRoot
    ) external nonReentrant onlyOperator(networkId) {
        if (amount == 0 || amount > freeTierPool[networkId]) revert InvalidFreeTierAmount();
        if (epochProofRoot == bytes32(0)) revert EmptyEpochProofRoot();

        FreeTierConfig storage cfg = freeTierConfig[networkId];
        uint64 effectiveInterval = cfg.minSettlementInterval >= globalMinFreeSettlementInterval
            ? cfg.minSettlementInterval
            : globalMinFreeSettlementInterval;
        if (effectiveInterval > 0 && cfg.lastSettledAt > 0) {
            if (block.timestamp < uint256(cfg.lastSettledAt) + uint256(effectiveInterval)) {
                revert FreeSettlementIntervalNotElapsed();
            }
        }

        (uint256 cWeight, uint256 cLast) = _sumWeightsAndValidate(computeWorkers, computeWeights);
        (uint256 vWeight, uint256 vLast) = _sumWeightsAndValidate(conversionWorkers, conversionWeights);
        if (cWeight == 0 && vWeight == 0) revert NoEligibleWorkers();

        uint256 computePool;
        uint256 conversionPool;
        if (vWeight == 0) {
            computePool = amount;
        } else if (cWeight == 0) {
            conversionPool = amount;
        } else {
            computePool = (amount * FREE_TIER_COMPUTE_SHARE_BPS) / BPS_DENOMINATOR;
            conversionPool = amount - computePool;
        }

        // CEI: deduct pool & record timestamp before crediting worker vaults / auto-stake
        freeTierPool[networkId] -= amount;
        cfg.lastSettledAt = uint64(block.timestamp);

        if (computePool > 0) {
            _distributeWithWeight(networkId, computePool, computeWorkers, computeWeights, cWeight, cLast);
        }
        if (conversionPool > 0) {
            _distributeWithWeight(networkId, conversionPool, conversionWorkers, conversionWeights, vWeight, vLast);
        }

        emit FreeTierPoolSettled(networkId, amount, computePool, conversionPool, epochProofRoot);
    }

    // -------------------------------------------------------------------------
    // 6. Protocol Governance & Treasury
    // -------------------------------------------------------------------------

    function setMinBreakageInterval(uint64 interval) external onlyGovernance {
        minBreakageInterval = interval;
        emit MinBreakageIntervalUpdated(interval);
    }

    function setGlobalMinFreeSettlementInterval(uint64 interval) external onlyGovernance {
        globalMinFreeSettlementInterval = interval;
        emit GlobalMinFreeSettlementIntervalUpdated(interval);
    }

    function proposeGovernance(address newGov) external onlyGovernance {
        require(newGov != address(0), "Zero governance");
        pendingGovernance = newGov;
        emit GovernanceProposed(governance, newGov);
    }

    function acceptGovernance() external {
        require(msg.sender == pendingGovernance, "Only pending governance");
        address previousGovernance = governance;
        governance = pendingGovernance;
        pendingGovernance = address(0);
        emit GovernanceTransferred(previousGovernance, governance);
    }

    function withdrawProtocolFees() external nonReentrant onlyGovernance {
        uint256 amount = protocolAccruedFees;
        require(amount > 0, "No fees");
        protocolAccruedFees = 0;
        _safeTransfer(protocolTreasury, amount);
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _createTaskInternal(
        uint256 networkId,
        address requester,
        bytes32 specHash,
        uint256 rewardAmount,
        uint64 leaseDuration,
        FundingSource fundingSource
    ) internal returns (uint256 taskId) {
        TrustNetwork storage net = networks[networkId];
        require(net.active, "Network inactive");
        require(rewardAmount > 0, "Zero reward");
        require(leaseDuration >= 5 minutes && leaseDuration <= 24 hours, "Invalid lease duration");
        require(
            net.subscriptionPool + net.activeEscrowVolume + rewardAmount <= maxEscrowCapacity(networkId),
            "Exceeds Trust Network collateral capacity"
        );

        net.activeEscrowVolume += rewardAmount;

        taskId = nextTaskId++;
        tasks[taskId] = Task({
            id: taskId,
            networkId: networkId,
            requester: requester,
            worker: address(0),
            specHash: specHash,
            resultHash: bytes32(0),
            rewardAmount: rewardAmount,
            leaseDuration: leaseDuration,
            deadline: 0,
            submittedAt: 0,
            fundingSource: fundingSource,
            status: TaskStatus.Open
        });

        emit TaskCreated(taskId, networkId, requester, rewardAmount, fundingSource);
    }

    function _distributeStakerYield(TrustNetwork storage net, uint256 stakerYield) internal {
        if (stakerYield == 0) return;
        uint256 activeDelegatedStake = net.totalDelegatedShares > 0
            ? (net.delegatedStake * net.activeDelegatedShares) / net.totalDelegatedShares
            : 0;
        uint256 yieldEligibleStake = net.selfBond + activeDelegatedStake;
        if (yieldEligibleStake > 0 && net.activeDelegatedShares > 0 && activeDelegatedStake > 0) {
            uint256 selfBondYield = (stakerYield * net.selfBond) / yieldEligibleStake;
            uint256 delegatedYield = stakerYield - selfBondYield;
            net.operatorRewards += selfBondYield;
            net.accRewardPerShare += (delegatedYield * ACC_PRECISION) / net.activeDelegatedShares;
        } else {
            net.operatorRewards += stakerYield;
        }
    }

    function _creditWorkerOrAutoStake(uint256 networkId, address worker, uint256 amount) internal {
        if (amount == 0) return;
        TrustNetwork storage net = networks[networkId];
        bool canAutoStake = workerAutoStake[networkId][worker] &&
            (net.selfBond * BPS_DENOMINATOR >= (net.selfBond + net.delegatedStake + amount) * MIN_SELF_BOND_RATIO_BPS);
        if (canAutoStake) {
            _delegateInternal(networkId, worker, amount);
            emit WorkerEarningsCredited(networkId, worker, amount, true);
        } else {
            workerVaultBalance[networkId][worker] += amount;
            emit WorkerEarningsCredited(networkId, worker, amount, false);
        }
    }

    function _delegateInternal(uint256 networkId, address staker, uint256 amount) internal returns (uint256 shares) {
        TrustNetwork storage net = networks[networkId];
        uint256 newTotalStake = net.selfBond + net.delegatedStake + amount;
        require(
            net.selfBond * BPS_DENOMINATOR >= newTotalStake * MIN_SELF_BOND_RATIO_BPS,
            "Exceeds operator self-bond ratio"
        );

        StakerPosition storage pos = stakers[networkId][staker];
        _harvestStakerToPending(net, pos);

        if (net.totalDelegatedShares == 0 || net.delegatedStake == 0) {
            shares = amount;
        } else {
            shares = (amount * net.totalDelegatedShares) / net.delegatedStake;
        }
        require(shares > 0, "Zero shares");

        net.delegatedStake += amount;
        net.totalDelegatedShares += shares;
        net.activeDelegatedShares += shares;
        pos.shares += shares;
        pos.rewardDebt = (pos.shares * net.accRewardPerShare) / ACC_PRECISION;

        emit StakeDelegated(networkId, staker, amount, shares);
    }

    function _harvestStakerToPending(TrustNetwork storage net, StakerPosition storage pos) internal {
        if (pos.shares == 0) return;
        uint256 accumulated = (pos.shares * net.accRewardPerShare) / ACC_PRECISION;
        if (accumulated > pos.rewardDebt) {
            pos.pendingRewards += (accumulated - pos.rewardDebt);
        }
    }

    function _sumWeightsAndValidate(
        address[] calldata workers,
        uint256[] calldata weights
    ) internal pure returns (uint256 totalWeight, uint256 lastNonZeroIdx) {
        uint256 len = workers.length;
        if (len != weights.length) revert ArrayMismatch();
        if (len > MAX_SETTLEMENT_WORKERS) revert TooManyWorkers();
        for (uint256 i = 0; i < len; i++) {
            uint256 w = weights[i];
            if (w == 0) continue;
            if (workers[i] == address(0)) revert ZeroWorker();
            totalWeight += w;
            lastNonZeroIdx = i;
        }
    }

    function _distributeWithWeight(
        uint256 networkId,
        uint256 pool,
        address[] calldata workers,
        uint256[] calldata weights,
        uint256 totalWeight,
        uint256 lastNonZeroIdx
    ) internal {
        uint256 distributed = 0;
        uint256 len = workers.length;
        for (uint256 i = 0; i < len; i++) {
            uint256 w = weights[i];
            if (w == 0) continue;
            uint256 share = (i == lastNonZeroIdx) ? pool - distributed : (pool * w) / totalWeight;
            distributed += share;
            _creditWorkerOrAutoStake(networkId, workers[i], share);
        }
    }

    function _distributeProRataToWorkers(
        uint256 networkId,
        uint256 pool,
        address[] calldata workers,
        uint256[] calldata weights
    ) internal returns (uint256 totalWeight) {
        uint256 lastNonZeroIdx;
        (totalWeight, lastNonZeroIdx) = _sumWeightsAndValidate(workers, weights);
        if (totalWeight == 0 || pool == 0) {
            return totalWeight;
        }
        _distributeWithWeight(networkId, pool, workers, weights, totalWeight, lastNonZeroIdx);
    }

    function _expiryEpochFor(uint64 expiryTs) internal pure returns (uint64) {
        return uint64((uint256(expiryTs) + SUBSCRIPTION_EPOCH_SECS - 1) / SUBSCRIPTION_EPOCH_SECS);
    }

    function _creditEpochBucket(uint256 networkId, uint64 expiryEpoch, uint256 amount) internal {
        if (amount == 0) return;
        if (!_epochEnqueued[networkId][expiryEpoch]) {
            _epochEnqueued[networkId][expiryEpoch] = true;
            uint64[] storage epochs = _networkExpiryEpochs[networkId];
            uint256 head = _epochHeadIndex[networkId];
            epochs.push(expiryEpoch);
            uint256 idx = epochs.length - 1;
            while (idx > head && epochs[idx - 1] > expiryEpoch) {
                epochs[idx] = epochs[idx - 1];
                idx--;
            }
            epochs[idx] = expiryEpoch;
        }
        epochSubscriptionPool[networkId][expiryEpoch] += amount;
    }

    function _debitEpochBucketsFifo(uint256 networkId, uint256 amount) internal returns (uint64 lastTouchedEpoch) {
        uint64[] storage epochs = _networkExpiryEpochs[networkId];
        uint256 head = _epochHeadIndex[networkId];
        uint256 len = epochs.length;
        uint256 remaining = amount;

        for (uint256 i = head; i < len && remaining > 0; i++) {
            uint64 ep = epochs[i];
            uint256 bal = epochSubscriptionPool[networkId][ep];
            if (bal == 0) continue;
            uint256 take = remaining <= bal ? remaining : bal;
            epochSubscriptionPool[networkId][ep] = bal - take;
            remaining -= take;
            lastTouchedEpoch = ep;
        }
        if (remaining != 0) revert InvalidState();
        _pruneEmptyHeadEpochs(networkId);
    }

    function _debitExpiredBuckets(uint256 networkId, uint256 amount) internal {
        uint64[] storage epochs = _networkExpiryEpochs[networkId];
        uint256 head = _epochHeadIndex[networkId];
        uint256 len = epochs.length;
        uint256 remaining = amount;

        for (uint256 i = head; i < len && remaining > 0; i++) {
            uint64 ep = epochs[i];
            if (block.timestamp < uint256(ep) * SUBSCRIPTION_EPOCH_SECS) {
                break;
            }
            uint256 bal = epochSubscriptionPool[networkId][ep];
            if (bal == 0) continue;
            uint256 take = remaining <= bal ? remaining : bal;
            epochSubscriptionPool[networkId][ep] = bal - take;
            remaining -= take;
        }
        require(remaining == 0, "Exceeds expired subscription breakage");
        _pruneEmptyHeadEpochs(networkId);
    }

    function _pruneEmptyHeadEpochs(uint256 networkId) internal {
        uint64[] storage epochs = _networkExpiryEpochs[networkId];
        uint256 head = _epochHeadIndex[networkId];
        uint256 len = epochs.length;
        while (head < len) {
            uint64 ep = epochs[head];
            if (epochSubscriptionPool[networkId][ep] != 0) {
                break;
            }
            _epochEnqueued[networkId][ep] = false;
            head++;
        }
        _epochHeadIndex[networkId] = head;
    }

    function _safeTransfer(address to, uint256 amount) internal {
        (bool success, bytes memory returndata) = address(usdt).call(
            abi.encodeWithSelector(IERC20.transfer.selector, to, amount)
        );
        if (!success || (returndata.length != 0 && (returndata.length < 32 || !abi.decode(returndata, (bool))))) {
            revert TransferFailed();
        }
    }

    function _safeTransferFrom(address from, address to, uint256 amount) internal {
        (bool success, bytes memory returndata) = address(usdt).call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, amount)
        );
        if (!success || (returndata.length != 0 && (returndata.length < 32 || !abi.decode(returndata, (bool))))) {
            revert TransferFailed();
        }
    }
}
