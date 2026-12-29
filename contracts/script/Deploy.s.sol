// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Script } from "forge-std/Script.sol";
import { console } from "forge-std/console.sol";

import { DisputeCourt } from "../src/DisputeCourt.sol";
import { EscrowFactory } from "../src/EscrowFactory.sol";
import { ChainlinkVRFAdapter } from "../src/randomness/ChainlinkVRFAdapter.sol";
import { MockRandomness } from "../src/randomness/MockRandomness.sol";
import { TestToken } from "../src/tokens/TestToken.sol";

/// @notice Deploys and links the whole system, then writes `deployments/<chainId>.json`.
/// @dev Works on Anvil (mock randomness) and Sepolia (Chainlink VRF). Refuses any other chain, because the
///      contracts are unaudited and for test use only.
contract Deploy is Script {
    uint256 private constant ANVIL = 31_337;
    uint256 private constant SEPOLIA = 11_155_111;

    error UnsupportedChain(uint256 chainId);

    function run() external {
        bool local = block.chainid == ANVIL;
        if (!local && block.chainid != SEPOLIA) revert UnsupportedChain(block.chainid);

        address deployer = msg.sender;
        address owner = vm.envOr("OWNER_ADDRESS", deployer);
        address treasury = vm.envOr("TREASURY_ADDRESS", deployer);
        uint256 startBlock = block.number;

        vm.startBroadcast();

        TestToken stakeToken = new TestToken("TrustLance Juror", "TLJ", 18, 1000e18);
        TestToken stablecoin = new TestToken("Mock USD", "mUSD", 6, 10_000e6);

        ChainlinkVRFAdapter vrf;
        address randomness;
        if (local) {
            randomness = address(new MockRandomness());
        } else {
            vrf = new ChainlinkVRFAdapter(
                vm.envAddress("VRF_COORDINATOR"),
                vm.envBytes32("VRF_KEY_HASH"),
                vm.envUint("VRF_SUBSCRIPTION_ID"),
                3,
                1_000_000
            );
            randomness = address(vrf);
        }

        DisputeCourt court = new DisputeCourt(
            address(stakeToken),
            randomness,
            vm.envOr("STAKE_PER_CASE", uint256(100e18)),
            vm.envOr("ARBITRATION_FEE", uint256(0.01 ether)),
            uint64(vm.envOr("COMMIT_PERIOD", uint256(1 days))),
            uint64(vm.envOr("REVEAL_PERIOD", uint256(1 days))),
            uint64(vm.envOr("DRAW_TIMEOUT", uint256(3 days)))
        );
        EscrowFactory factory = new EscrowFactory(
            deployer, treasury, address(court), uint16(vm.envOr("FEE_BPS", uint256(100)))
        );

        // One-time links. After these calls the deployer has no power over the court or the adapter.
        court.setFactory(address(factory));
        if (!local) vrf.setConsumer(address(court));
        factory.setTokenAllowed(address(stablecoin), true);
        if (owner != deployer) factory.transferOwnership(owner);

        vm.stopBroadcast();

        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        vm.serializeUint(json, "startBlock", startBlock);
        vm.serializeAddress(json, "factory", address(factory));
        vm.serializeAddress(json, "court", address(court));
        vm.serializeAddress(json, "reputation", address(factory.reputation()));
        vm.serializeAddress(json, "randomness", randomness);
        vm.serializeString(json, "randomnessKind", local ? "mock" : "chainlink-vrf");
        vm.serializeAddress(json, "stakeToken", address(stakeToken));
        json = vm.serializeAddress(json, "stablecoin", address(stablecoin));
        string memory path = string.concat(
            vm.envOr("DEPLOYMENTS_DIR", string("deployments")), "/", vm.toString(block.chainid), ".json"
        );
        vm.writeJson(json, path);
        console.log("Wrote", path);
        if (owner != deployer) console.log("The new owner must call acceptOwnership():", owner);
    }
}
