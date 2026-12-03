// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import "../MockUSDT.sol";
import "../MagmaComputeEscrow.sol";

interface Vm {
    function envUint(string calldata name) external view returns (uint256 value);
    function envOr(string calldata name, uint256 defaultValue) external view returns (uint256 value);
    function envOr(string calldata name, address defaultValue) external view returns (address value);
    function addr(uint256 privateKey) external pure returns (address keyAddr);
    function toString(address value) external pure returns (string memory);
    function toString(uint256 value) external pure returns (string memory);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

library console2 {
    address internal constant CONSOLE_ADDRESS = 0x000000000000000000636F6e736F6c652e6c6f67;

    function log(string memory p0) internal view {
        (bool ok, ) = CONSOLE_ADDRESS.staticcall(abi.encodeWithSignature("log(string)", p0));
        ok;
    }
}

/**
 * @title DeployTestnetMagma
 * @notice Production-safe Sepolia / EVM Testnet deployment script for Magma (magma.crypto).
 *         Zero hardcoded private keys: reads DEPLOYER_PK from environment strictly via vm.envUint.
 *
 *         Supports two modes out of the box:
 *         1. Single-wallet mode (default): OPERATOR_ADDR, STAKER_ADDR, WORKER_ADDR, CLIENT_ADDR,
 *            and TREASURY_ADDR all default to vm.addr(DEPLOYER_PK) — fund just 1 wallet from faucet!
 *         2. Multi-wallet mode: override any role address via env vars; if OPERATOR_ADDR or
 *            STAKER_ADDR differs from deployer, pass OPERATOR_PK / STAKER_PK accordingly.
 */
contract DeployTestnetMagma {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 constant USDT = 1_000_000; // 6 decimals

    function run() external returns (address usdtAddr, address escrowAddr, uint256 networkId) {
        uint256 deployerPk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(deployerPk);

        address treasuryAddr = vm.envOr("TREASURY_ADDR", deployer);
        address operatorAddr = vm.envOr("OPERATOR_ADDR", deployer);
        address stakerAddr   = vm.envOr("STAKER_ADDR", deployer);
        address workerAddr   = vm.envOr("WORKER_ADDR", deployer);
        address clientAddr   = vm.envOr("CLIENT_ADDR", deployer);

        uint256 operatorPk = vm.envOr("OPERATOR_PK", deployerPk);
        uint256 stakerPk   = vm.envOr("STAKER_PK", deployerPk);

        require(vm.addr(operatorPk) == operatorAddr, "OPERATOR_PK does not match OPERATOR_ADDR");
        require(vm.addr(stakerPk) == stakerAddr, "STAKER_PK does not match STAKER_ADDR");

        uint256 minBreakageInterval = vm.envOr("MAGMA_MIN_BREAKAGE_INTERVAL", uint256(0));
        require(minBreakageInterval <= type(uint64).max, "Breakage interval overflow");

        bool singleWallet = (operatorAddr == deployer && stakerAddr == deployer);

        // 1. Deploy MockUSDT & MagmaComputeEscrow, mint mUSDt to all roles, configure Bounty Vault
        vm.startBroadcast(deployerPk);
        MockUSDT usdt = new MockUSDT();
        MagmaComputeEscrow escrow = new MagmaComputeEscrow(address(usdt), treasuryAddr);

        if (minBreakageInterval > 0) {
            escrow.setMinBreakageInterval(uint64(minBreakageInterval));
        }

        usdt.mint(operatorAddr, 20_000 * USDT);
        usdt.mint(stakerAddr,   80_000 * USDT);
        usdt.mint(clientAddr,      500 * USDT);
        usdt.mint(deployer,      5_000 * USDT);

        // Approve and fund Useful-Work Bounty Vault (5,000 mUSDt)
        usdt.approve(address(escrow), type(uint256).max);
        escrow.fundBountyVault(5_000 * USDT);
        escrow.configureBountyPolicy(500 * USDT, 50_000 * USDT, 1_000 * USDT, deployer);

        if (singleWallet) {
            // Single-wallet path: register network, approve worker, create plans, delegate stake in one broadcast
            networkId = _setupOperatorAndPlans(escrow, workerAddr);
            escrow.delegateStake(networkId, 80_000 * USDT);
            vm.stopBroadcast();
        } else {
            vm.stopBroadcast();

            // 2. Multi-wallet Operator broadcast
            vm.startBroadcast(operatorPk);
            usdt.approve(address(escrow), type(uint256).max);
            networkId = _setupOperatorAndPlans(escrow, workerAddr);
            vm.stopBroadcast();

            // 3. Multi-wallet Staker broadcast
            vm.startBroadcast(stakerPk);
            usdt.approve(address(escrow), type(uint256).max);
            escrow.delegateStake(networkId, 80_000 * USDT);
            vm.stopBroadcast();
        }

        usdtAddr = address(usdt);
        escrowAddr = address(escrow);

        console2.log(string.concat("MAGMA_USDT_ADDR=", vm.toString(usdtAddr)));
        console2.log(string.concat("MAGMA_ESCROW_ADDR=", vm.toString(escrowAddr)));
        console2.log(string.concat("MAGMA_NETWORK_ID=", vm.toString(networkId)));
    }

    function _setupOperatorAndPlans(
        MagmaComputeEscrow escrow,
        address workerAddr
    ) internal returns (uint256 networkId) {
        networkId = escrow.registerTrustNetwork(
            "Magma Sepolia Alpha",
            MagmaComputeEscrow.TrustTier.Verified,
            8_000,
            900,
            800,
            20_000 * USDT
        );
        escrow.setWorkerApproval(networkId, workerAddr, true);

        // Plan #1: Starter Chat & Code (10 mUSDt / 30 days / 200,000 CU, $0.06 / 1k CU top-up)
        escrow.createSubscriptionPlan(
            networkId,
            "Starter Chat & Code (10 mUSDt/mese)",
            10 * USDT,
            30 days,
            200_000,
            60_000,
            3, // InteractiveChat (1) | CodingAgent (2)
            1,
            1
        );

        // Plan #2: Heavy Forge Batch & LoRA (250 mUSDt / 30 days / 6,250,000 CU, $0.045 / 1k CU top-up)
        escrow.createSubscriptionPlan(
            networkId,
            "Heavy Forge Batch & LoRA (250 mUSDt/mese)",
            250 * USDT,
            30 days,
            6_250_000,
            45_000,
            28, // BatchInference (4) | LoraTraining (8) | Multimodal (16)
            5_000,
            3
        );
    }
}
