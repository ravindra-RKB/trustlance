// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Ruling } from "./IDisputeCourt.sol";

interface IEscrow {
    enum MilestoneState {
        Funded,
        Submitted,
        Approved,
        Disputed,
        Resolved,
        Refunded
    }

    struct Milestone {
        uint256 amount;
        uint64 deadline;
        uint64 submittedAt;
        MilestoneState state;
        uint256 disputeId;
        bytes32 contentHash;
    }

    struct InitParams {
        address client;
        address freelancer;
        address token;
        address treasury;
        uint16 feeBps;
        uint32 reviewPeriod;
        uint256[] amounts;
        uint64[] deadlines;
    }

    function initialize(InitParams calldata params) external payable;

    /// @notice Delivers the court's decision for a disputed milestone.
    function rule(uint256 milestoneId, Ruling ruling) external;
}
