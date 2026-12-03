// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import "../MockUSDT.sol";
import "../MagmaComputeEscrow.sol";

interface Vm {
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

/**
 * @title SetupLocalMagma
 * @notice Bootstraps a complete Magma environment on local Anvil with fake ETH & fake USDt:
 *         - Account #0: Governance / Protocol Treasury (magma.crypto) & Bounty Sponsor
 *         - Account #1: Trust Network Operator (Trusted Advisor, 20,000 mUSDt self-bond)
 *         - Account #2: External USDt Staker (80,000 mUSDt delegated -> 100,000 mUSDt total stake)
 *         - Account #3: Compute Worker (RTX 3070 GPU node)
 *         - Account #4: End-User Client (500 mUSDt ready to buy a 10 mUSDt subscription pass)
 */
contract SetupLocalMagma {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Standard deterministic Anvil BIP-39 private keys (local devnet ONLY!)
    uint256 constant PK_GOV      = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant PK_OPERATOR = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 constant PK_STAKER   = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a;

    address constant ADDR_GOV      = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address constant ADDR_OPERATOR = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address constant ADDR_STAKER   = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address constant ADDR_WORKER   = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;
    address constant ADDR_CLIENT   = 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65;

    uint256 constant USDT = 1_000_000;

    function run() external returns (address usdtAddr, address escrowAddr) {
        // 1. Deploy MockUSDT & MagmaComputeEscrow and mint test balances
        vm.startBroadcast(PK_GOV);
        MockUSDT usdt = new MockUSDT();
        MagmaComputeEscrow escrow = new MagmaComputeEscrow(address(usdt), ADDR_GOV);

        usdt.mint(ADDR_OPERATOR, 20_000 * USDT);
        usdt.mint(ADDR_STAKER,   80_000 * USDT);
        usdt.mint(ADDR_CLIENT,      500 * USDT);
        usdt.mint(ADDR_GOV,       5_000 * USDT);

        // Fund Useful-Work Bounty Vault with 5,000 mUSDt
        usdt.approve(address(escrow), 5_000 * USDT);
        escrow.fundBountyVault(5_000 * USDT);
        escrow.configureBountyPolicy(500 * USDT, 50_000 * USDT, 1_000 * USDT, ADDR_GOV);
        vm.stopBroadcast();

        // 2. Operator registers "Magma Verified Alpha" (80/9/8/3) + approves RTX 3070 Worker + creates 2 specialized plans
        vm.startBroadcast(PK_OPERATOR);
        usdt.approve(address(escrow), type(uint256).max);
        uint256 netId = escrow.registerTrustNetwork(
            "Magma Verified Alpha",
            MagmaComputeEscrow.TrustTier.Verified,
            8_000,
            900,
            800,
            20_000 * USDT
        );
        escrow.setWorkerApproval(netId, ADDR_WORKER, true);

        // Plan #1: Starter Chat & Code (10 USDt / 30 days / 200,000 CU, $0.06 / 1k CU top-up)
        escrow.createSubscriptionPlan(
            netId,
            "Starter Chat & Code (10 USDt/mese)",
            10 * USDT,
            30 days,
            200_000,
            60_000,
            3, // InteractiveChat (1) | CodingAgent (2)
            1,
            1
        );

        // Plan #2: Heavy Forge Batch & LoRA (250 USDt / 30 days / 6,250,000 CU, $0.045 / 1k CU top-up, NO chat)
        escrow.createSubscriptionPlan(
            netId,
            "Heavy Forge Batch & LoRA (250 USDt/mese)",
            250 * USDT,
            30 days,
            6_250_000,
            45_000,
            28, // BatchInference (4) | LoraTraining (8) | Multimodal (16)
            5_000,
            3
        );
        vm.stopBroadcast();

        // 3. Staker delegates 80,000 mUSDt -> Total Network Stake = 100,000 mUSDt (20% self-bond / 80% delegated)
        vm.startBroadcast(PK_STAKER);
        usdt.approve(address(escrow), type(uint256).max);
        escrow.delegateStake(netId, 80_000 * USDT);
        vm.stopBroadcast();

        return (address(usdt), address(escrow));
    }
}
