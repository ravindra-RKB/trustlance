// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IReputation {
    /// @notice Called once by an escrow when its job is completed.
    function recordCompletion(address client, address freelancer) external;
}
