// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { IEscrowFactory } from "./interfaces/IEscrowFactory.sol";
import { IReputation } from "./interfaces/IReputation.sol";

/// @title Reputation
/// @notice Permanent record of completed jobs and ratings. There is no owner and no way to transfer,
///         edit or delete a record.
contract Reputation is IReputation {
    struct Profile {
        uint64 jobsAsClient;
        uint64 jobsAsFreelancer;
        uint64 ratingCount;
        uint64 ratingSum;
    }

    struct CompletedJob {
        address client;
        address freelancer;
        bool clientRated;
        bool freelancerRated;
    }

    uint8 public constant MIN_STARS = 1;
    uint8 public constant MAX_STARS = 5;
    uint256 public constant MAX_COMMENT_BYTES = 500;

    IEscrowFactory public immutable factory;

    mapping(address account => Profile) private _profiles;
    mapping(address escrow => CompletedJob) private _completedJobs;

    event JobCompleted(address indexed escrow, address indexed client, address indexed freelancer);
    event Rated(
        address indexed escrow, address indexed rater, address indexed ratee, uint8 stars, string comment
    );

    error OnlyEscrow();
    error AlreadyRecorded();
    error JobNotCompleted();
    error NotJobParty();
    error AlreadyRated();
    error InvalidStars();
    error CommentTooLong();

    /// @param factory_ The factory whose escrows may record jobs. The factory deploys this contract.
    constructor(address factory_) {
        factory = IEscrowFactory(factory_);
    }

    /// @inheritdoc IReputation
    function recordCompletion(address client, address freelancer) external {
        if (!factory.isEscrow(msg.sender)) revert OnlyEscrow();
        if (_completedJobs[msg.sender].client != address(0)) revert AlreadyRecorded();

        _completedJobs[msg.sender] = CompletedJob(client, freelancer, false, false);
        ++_profiles[client].jobsAsClient;
        ++_profiles[freelancer].jobsAsFreelancer;
        emit JobCompleted(msg.sender, client, freelancer);
    }

    /// @notice Rates the other party of a completed job. Each party can do this once per job.
    function rate(address escrow, uint8 stars, string calldata comment) external {
        if (stars < MIN_STARS || stars > MAX_STARS) revert InvalidStars();
        if (bytes(comment).length > MAX_COMMENT_BYTES) revert CommentTooLong();

        CompletedJob storage job = _completedJobs[escrow];
        address client = job.client;
        address freelancer = job.freelancer;
        if (client == address(0)) revert JobNotCompleted();

        address ratee;
        if (msg.sender == client) {
            if (job.clientRated) revert AlreadyRated();
            job.clientRated = true;
            ratee = freelancer;
        } else if (msg.sender == freelancer) {
            if (job.freelancerRated) revert AlreadyRated();
            job.freelancerRated = true;
            ratee = client;
        } else {
            revert NotJobParty();
        }

        Profile storage profile = _profiles[ratee];
        ++profile.ratingCount;
        profile.ratingSum += stars;
        emit Rated(escrow, msg.sender, ratee, stars, comment);
    }

    function getProfile(address account) external view returns (Profile memory) {
        return _profiles[account];
    }

    function getCompletedJob(address escrow) external view returns (CompletedJob memory) {
        return _completedJobs[escrow];
    }
}
