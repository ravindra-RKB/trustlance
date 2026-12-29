// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Clones } from "@openzeppelin/contracts/proxy/Clones.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";
import { ReentrancyGuardTransient } from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import { Escrow } from "./Escrow.sol";
import { Reputation } from "./Reputation.sol";
import { IEscrow } from "./interfaces/IEscrow.sol";
import { IEscrowFactory } from "./interfaces/IEscrowFactory.sol";

/// @title EscrowFactory
/// @notice Creates and funds one Escrow clone per job.
/// @dev The owner can pause new jobs, edit the token allowlist, and change the fee (within MAX_FEE_BPS) and
///      treasury for future jobs. None of these affect an escrow that already exists.
contract EscrowFactory is IEscrowFactory, Ownable2Step, Pausable, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    struct JobParams {
        /// Invited freelancer, or zero to accept applications.
        address freelancer;
        /// Allowlisted ERC-20, or zero for ETH.
        address token;
        uint32 reviewPeriod;
        /// Highest fee the client agrees to, so a fee change cannot slip in before the transaction lands.
        uint16 maxFeeBps;
        uint256[] amounts;
        uint64[] deadlines;
        /// JSON with title, description, category, skills and milestone names. Emitted, not stored.
        string metadata;
    }

    /// @notice The platform fee can never exceed 5%.
    uint16 public constant MAX_FEE_BPS = 500;
    uint256 public constant MAX_MILESTONES = 20;
    uint32 public constant MIN_REVIEW_PERIOD = 1 days;
    uint32 public constant MAX_REVIEW_PERIOD = 30 days;
    uint256 public constant MAX_METADATA_BYTES = 8192;

    address public immutable escrowImplementation;
    address public immutable court;
    Reputation public immutable reputation;

    uint16 public feeBps;
    address public treasury;
    uint256 public jobCount;
    mapping(address account => bool) public isEscrow;
    mapping(address token => bool) public isTokenAllowed;

    event JobCreated(
        uint256 indexed jobId,
        address indexed escrow,
        address indexed client,
        address freelancer,
        address token,
        uint256 total,
        string metadata
    );
    event JobTerms(
        address indexed escrow, uint16 feeBps, uint32 reviewPeriod, uint256[] amounts, uint64[] deadlines
    );
    event FeeUpdated(uint16 feeBps);
    event TreasuryUpdated(address indexed treasury);
    event TokenAllowed(address indexed token, bool allowed);

    error FeeTooHigh();
    error ZeroAddress();
    error TokenNotAllowed();
    error InvalidMilestones();
    error InvalidDeadline();
    error InvalidReviewPeriod();
    error InvalidFreelancer();
    error InvalidMetadata();
    error WrongEthAmount();
    error UnsupportedToken();

    constructor(address owner_, address treasury_, address court_, uint16 feeBps_) Ownable(owner_) {
        if (treasury_ == address(0) || court_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        treasury = treasury_;
        court = court_;
        feeBps = feeBps_;
        reputation = new Reputation(address(this));
        escrowImplementation = address(new Escrow(court_, address(reputation)));
        emit TreasuryUpdated(treasury_);
        emit FeeUpdated(feeBps_);
    }

    /// @notice Creates a job and locks the full amount of every milestone in its own escrow.
    /// @dev Send the exact total as ETH, or approve this contract for the exact total of an allowlisted token.
    function createJob(JobParams calldata params)
        external
        payable
        whenNotPaused
        nonReentrant
        returns (address escrow)
    {
        uint256 total = _validate(params);
        bool isEth = params.token == address(0);
        if (msg.value != (isEth ? total : 0)) revert WrongEthAmount();

        uint256 jobId = ++jobCount;
        escrow = Clones.clone(escrowImplementation);
        isEscrow[escrow] = true;
        emit JobCreated(jobId, escrow, msg.sender, params.freelancer, params.token, total, params.metadata);
        emit JobTerms(escrow, feeBps, params.reviewPeriod, params.amounts, params.deadlines);

        IEscrow(escrow).initialize{ value: msg.value }(
            IEscrow.InitParams({
                client: msg.sender,
                freelancer: params.freelancer,
                token: params.token,
                treasury: treasury,
                feeBps: feeBps,
                reviewPeriod: params.reviewPeriod,
                amounts: params.amounts,
                deadlines: params.deadlines
            })
        );

        if (!isEth) {
            IERC20 token = IERC20(params.token);
            // Compare balances instead of trusting the transfer: a fee-on-transfer token would leave the escrow
            // short. Using the difference also ignores tokens sent to the predictable clone address earlier.
            uint256 balanceBefore = token.balanceOf(escrow);
            token.safeTransferFrom(msg.sender, escrow, total);
            if (token.balanceOf(escrow) - balanceBefore != total) revert UnsupportedToken();
        }
    }

    // ------------------------------------------------------------------ owner

    /// @notice Sets the fee for future jobs.
    function setFee(uint16 feeBps_) external onlyOwner {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = feeBps_;
        emit FeeUpdated(feeBps_);
    }

    /// @notice Sets the fee recipient for future jobs.
    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasuryUpdated(treasury_);
    }

    /// @notice Allows or disallows an ERC-20 for future jobs.
    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        isTokenAllowed[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    /// @notice Blocks new jobs. Existing escrows and disputes keep working.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // --------------------------------------------------------------- internal

    function _validate(JobParams calldata params) private view returns (uint256 total) {
        uint256 count = params.amounts.length;
        if (count == 0 || count > MAX_MILESTONES || count != params.deadlines.length) {
            revert InvalidMilestones();
        }
        if (params.token != address(0) && !isTokenAllowed[params.token]) revert TokenNotAllowed();
        if (params.freelancer == msg.sender) revert InvalidFreelancer();
        if (params.reviewPeriod < MIN_REVIEW_PERIOD || params.reviewPeriod > MAX_REVIEW_PERIOD) {
            revert InvalidReviewPeriod();
        }
        if (feeBps > params.maxFeeBps) revert FeeTooHigh();
        uint256 metadataLength = bytes(params.metadata).length;
        if (metadataLength == 0 || metadataLength > MAX_METADATA_BYTES) revert InvalidMetadata();

        uint256 previousDeadline = block.timestamp;
        for (uint256 i; i < count; ++i) {
            uint256 amount = params.amounts[i];
            uint256 deadline = params.deadlines[i];
            if (amount == 0) revert InvalidMilestones();
            if (i == 0 ? deadline <= previousDeadline : deadline < previousDeadline) {
                revert InvalidDeadline();
            }
            previousDeadline = deadline;
            total += amount;
        }
    }
}
