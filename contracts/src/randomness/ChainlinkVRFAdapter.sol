// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { IRandomnessConsumer, IRandomnessProvider } from "../interfaces/IRandomness.sol";
import { IVRFCoordinatorV2Plus } from "../interfaces/chainlink/IVRFCoordinatorV2Plus.sol";
import { VRFV2PlusClient } from "../interfaces/chainlink/VRFV2PlusClient.sol";

/// @title ChainlinkVRFAdapter
/// @notice Connects DisputeCourt to Chainlink VRF v2.5.
/// @dev Chainlink's own base contract lets an owner swap the coordinator, which would let that owner choose
///      jurors. This adapter keeps the coordinator immutable and lets the deployer set the consumer only once.
contract ChainlinkVRFAdapter is IRandomnessProvider {
    IVRFCoordinatorV2Plus public immutable coordinator;
    bytes32 public immutable keyHash;
    uint256 public immutable subscriptionId;
    uint16 public immutable requestConfirmations;
    uint32 public immutable callbackGasLimit;
    address private immutable _deployer;

    /// @notice The only contract allowed to request randomness (DisputeCourt).
    address public consumer;

    event ConsumerSet(address indexed consumer);
    event RandomnessRequested(uint256 indexed requestId);
    event RandomnessFulfilled(uint256 indexed requestId);

    error OnlyConsumer();
    error OnlyCoordinator();
    error OnlyDeployer();
    error ConsumerAlreadySet();
    error ZeroAddress();

    constructor(
        address coordinator_,
        bytes32 keyHash_,
        uint256 subscriptionId_,
        uint16 requestConfirmations_,
        uint32 callbackGasLimit_
    ) {
        if (coordinator_ == address(0)) revert ZeroAddress();
        coordinator = IVRFCoordinatorV2Plus(coordinator_);
        keyHash = keyHash_;
        subscriptionId = subscriptionId_;
        requestConfirmations = requestConfirmations_;
        callbackGasLimit = callbackGasLimit_;
        _deployer = msg.sender;
    }

    /// @notice Links the court. Callable once, by the deployer.
    function setConsumer(address consumer_) external {
        if (msg.sender != _deployer) revert OnlyDeployer();
        if (consumer != address(0)) revert ConsumerAlreadySet();
        if (consumer_ == address(0)) revert ZeroAddress();
        consumer = consumer_;
        emit ConsumerSet(consumer_);
    }

    /// @inheritdoc IRandomnessProvider
    function requestRandomness() external returns (uint256 requestId) {
        if (msg.sender != consumer) revert OnlyConsumer();
        requestId = coordinator.requestRandomWords(
            VRFV2PlusClient.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: requestConfirmations,
                callbackGasLimit: callbackGasLimit,
                numWords: 1,
                extraArgs: VRFV2PlusClient._argsToBytes(VRFV2PlusClient.ExtraArgsV1({ nativePayment: false }))
            })
        );
        emit RandomnessRequested(requestId);
    }

    /// @notice Entry point called by the VRF coordinator. The name is fixed by Chainlink.
    function rawFulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) external {
        if (msg.sender != address(coordinator)) revert OnlyCoordinator();
        emit RandomnessFulfilled(requestId);
        IRandomnessConsumer(consumer).fulfillRandomness(requestId, randomWords[0]);
    }
}
