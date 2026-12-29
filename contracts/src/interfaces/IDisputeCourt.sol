// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Outcome of a dispute, as delivered to the escrow.
enum Ruling {
    None,
    ClientWins,
    FreelancerWins,
    Split
}

interface IDisputeCourt {
    /// @notice Exact ETH amount that must be sent with `createDispute`.
    function arbitrationFee() external view returns (uint256);

    /// @notice Opens a dispute for the calling escrow.
    function createDispute(address client, address freelancer, uint256 milestoneId)
        external
        payable
        returns (uint256 disputeId);
}
