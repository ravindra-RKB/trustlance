// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { IRandomnessConsumer, IRandomnessProvider } from "../interfaces/IRandomness.sol";

/// @title MockRandomness
/// @notice Local-only randomness. Anyone can answer a request and the block producer can predict the word,
///         so the constructor refuses to deploy on any chain except Anvil.
contract MockRandomness is IRandomnessProvider {
    uint256 private constant ANVIL_CHAIN_ID = 31_337;

    uint256 public lastRequestId;
    mapping(uint256 requestId => address consumer) public consumerOf;

    event RandomnessRequested(uint256 indexed requestId, address indexed consumer);
    event RandomnessFulfilled(uint256 indexed requestId, uint256 randomWord);

    error LocalChainOnly();
    error UnknownRequest();

    constructor() {
        if (block.chainid != ANVIL_CHAIN_ID) revert LocalChainOnly();
    }

    /// @inheritdoc IRandomnessProvider
    function requestRandomness() external returns (uint256 requestId) {
        requestId = ++lastRequestId;
        consumerOf[requestId] = msg.sender;
        emit RandomnessRequested(requestId, msg.sender);
    }

    /// @notice Answers a pending request with a pseudo-random word.
    function fulfill(uint256 requestId) external {
        _fulfill(requestId, uint256(keccak256(abi.encode(block.prevrandao, block.number, requestId))));
    }

    /// @notice Answers a pending request with a chosen word, for deterministic tests.
    function fulfillWith(uint256 requestId, uint256 randomWord) external {
        _fulfill(requestId, randomWord);
    }

    function _fulfill(uint256 requestId, uint256 randomWord) private {
        address consumer = consumerOf[requestId];
        if (consumer == address(0)) revert UnknownRequest();
        delete consumerOf[requestId];
        emit RandomnessFulfilled(requestId, randomWord);
        IRandomnessConsumer(consumer).fulfillRandomness(requestId, randomWord);
    }
}
