// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Initializable } from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuardTransient } from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import { IDisputeCourt, Ruling } from "./interfaces/IDisputeCourt.sol";
import { IEscrow } from "./interfaces/IEscrow.sol";
import { IReputation } from "./interfaces/IReputation.sol";

/// @title Escrow
/// @notice Holds the money for one job and releases it milestone by milestone.
/// @dev Deployed once by EscrowFactory and then cloned per job. Every payout is credited here and collected
///      with `withdraw`, so no recipient can block another. Fee, treasury, court and token are fixed when the
///      job is created; no platform account has any power over a live escrow.
contract Escrow is IEscrow, Initializable, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    /// @notice A pending offer to close every open milestone at an agreed percentage.
    struct Settlement {
        address proposer;
        uint16 freelancerBps;
        uint64 nonce;
    }

    struct Job {
        address client;
        address freelancer;
        address token;
        address treasury;
        uint16 feeBps;
        uint32 reviewPeriod;
        bool accepted;
        bool closed;
        bool completed;
        uint256 lockedAmount;
        uint256 totalCredits;
    }

    uint256 private constant BPS = 10_000;
    uint256 public constant MAX_TEXT_BYTES = 1000;

    address public immutable factory;
    IDisputeCourt public immutable court;
    IReputation public immutable reputation;

    address public client;
    /// @notice The invited freelancer, or zero while the job is open to applications.
    address public freelancer;
    /// @notice ERC-20 used for the job, or zero for ETH.
    address public token;
    address public treasury;
    uint16 public feeBps;
    uint32 public reviewPeriod;
    bool public accepted;
    /// @notice True when no milestone is open any more.
    bool public closed;
    /// @notice True when the job closed with at least one milestone approved or resolved.
    bool public completed;

    uint64 private _openMilestones;
    uint64 private _stateNonce;
    /// @notice Money still assigned to open milestones.
    uint256 public lockedAmount;
    /// @notice Money already released but not withdrawn yet.
    uint256 public totalCredits;

    Milestone[] private _milestones;
    Settlement private _settlement;
    mapping(address account => uint256 amount) public credits;
    mapping(address account => bool) public hasApplied;

    event Applied(address indexed applicant, string message);
    event FreelancerInvited(address indexed freelancer);
    event JobAccepted(address indexed freelancer);
    event JobCancelled();
    event WorkSubmitted(
        uint256 indexed milestoneId, string workLink, bytes32 contentHash, uint64 reviewEndsAt
    );
    event MilestoneApproved(uint256 indexed milestoneId, bool afterTimeout);
    event DeadlineExtended(uint256 indexed milestoneId, uint64 deadline);
    event MilestoneRefunded(uint256 indexed milestoneId);
    event DisputeOpened(uint256 indexed milestoneId, uint256 indexed disputeId, string reason);
    event EvidenceSubmitted(uint256 indexed milestoneId, address indexed party, string evidence);
    event MilestoneResolved(
        uint256 indexed milestoneId, uint256 toClient, uint256 toFreelancer, bool byCourt
    );
    event SettlementProposed(address indexed proposer, uint16 freelancerBps, uint64 nonce);
    event SettlementWithdrawn();
    event SettlementAccepted(address indexed acceptedBy, uint16 freelancerBps);
    event Credited(address indexed account, uint256 amount);
    event Withdrawn(address indexed account, address indexed to, uint256 amount);
    event JobClosed(bool completed);

    error OnlyFactory();
    error OnlyClient();
    error OnlyFreelancer();
    error OnlyParty();
    error OnlyCourt();
    error AlreadyAccepted();
    error NotAccepted();
    error AlreadyClosed();
    error AlreadyApplied();
    error NotOpenToApplications();
    error InvalidFreelancer();
    error InvalidMilestone();
    error WrongState(MilestoneState current);
    error DeadlinePassed();
    error DeadlineNotPassed();
    error InvalidDeadline();
    error ReviewPeriodOver();
    error ReviewPeriodActive();
    error EmptyWork();
    error TextTooLong();
    error InvalidBps();
    error StaleSettlement();
    error OwnSettlement();
    error NothingToSettle();
    error NothingToWithdraw();
    error InvalidRecipient();
    error EthTransferFailed();

    modifier onlyClient() {
        if (msg.sender != client) revert OnlyClient();
        _;
    }

    modifier onlyAcceptedFreelancer() {
        if (!accepted) revert NotAccepted();
        if (msg.sender != freelancer) revert OnlyFreelancer();
        _;
    }

    modifier onlyParty() {
        if (!accepted) revert NotAccepted();
        if (msg.sender != client && msg.sender != freelancer) revert OnlyParty();
        _;
    }

    constructor(address court_, address reputation_) {
        factory = msg.sender;
        court = IDisputeCourt(court_);
        reputation = IReputation(reputation_);
        _disableInitializers();
    }

    /// @inheritdoc IEscrow
    /// @dev The factory validates all parameters and guarantees that the full amount is deposited in the
    ///      same transaction.
    function initialize(InitParams calldata params) external payable initializer {
        if (msg.sender != factory) revert OnlyFactory();

        client = params.client;
        freelancer = params.freelancer;
        token = params.token;
        treasury = params.treasury;
        feeBps = params.feeBps;
        reviewPeriod = params.reviewPeriod;

        uint256 total;
        uint256 count = params.amounts.length;
        for (uint256 i; i < count; ++i) {
            total += params.amounts[i];
            _milestones.push(
                Milestone({
                    amount: params.amounts[i],
                    deadline: params.deadlines[i],
                    submittedAt: 0,
                    state: MilestoneState.Funded,
                    disputeId: 0,
                    contentHash: bytes32(0)
                })
            );
        }
        // Safe: the factory caps the number of milestones at 20.
        // forge-lint: disable-next-line(unsafe-typecast)
        _openMilestones = uint64(count);
        lockedAmount = total;
    }

    // ---------------------------------------------------------------- hiring

    /// @notice Applies for a job that has no invited freelancer. One application per account.
    function applyForJob(string calldata message) external {
        if (closed) revert AlreadyClosed();
        if (accepted || freelancer != address(0)) revert NotOpenToApplications();
        if (msg.sender == client) revert InvalidFreelancer();
        if (hasApplied[msg.sender]) revert AlreadyApplied();
        _checkText(message);
        hasApplied[msg.sender] = true;
        emit Applied(msg.sender, message);
    }

    /// @notice Invites a freelancer. Pass zero to withdraw an invitation and reopen the job.
    function inviteFreelancer(address freelancer_) external onlyClient {
        if (closed) revert AlreadyClosed();
        if (accepted) revert AlreadyAccepted();
        if (freelancer_ == client) revert InvalidFreelancer();
        freelancer = freelancer_;
        emit FreelancerInvited(freelancer_);
    }

    /// @notice The invited freelancer accepts the terms. Only possible before the first deadline.
    function acceptJob() external {
        if (closed) revert AlreadyClosed();
        if (accepted) revert AlreadyAccepted();
        if (msg.sender != freelancer) revert OnlyFreelancer();
        if (block.timestamp > _milestones[0].deadline) revert DeadlinePassed();
        accepted = true;
        emit JobAccepted(msg.sender);
    }

    /// @notice Cancels a job nobody has accepted and refunds the client in full.
    function cancelUnaccepted() external onlyClient {
        if (closed) revert AlreadyClosed();
        if (accepted) revert AlreadyAccepted();
        uint256 count = _milestones.length;
        for (uint256 i; i < count; ++i) {
            _refund(i);
        }
        emit JobCancelled();
        _closeIfDone();
    }

    // ------------------------------------------------------------- milestones

    /// @notice Submits work for a milestone and starts the client's review period.
    /// @param workLink Where the client can open the work.
    /// @param contentHash Hash of the delivered content, so both sides can later prove what was delivered.
    function submitWork(uint256 milestoneId, string calldata workLink, bytes32 contentHash)
        external
        onlyAcceptedFreelancer
    {
        Milestone storage m = _inState(milestoneId, MilestoneState.Funded);
        if (block.timestamp > m.deadline) revert DeadlinePassed();
        if (bytes(workLink).length == 0 || contentHash == bytes32(0)) revert EmptyWork();
        _checkText(workLink);

        m.state = MilestoneState.Submitted;
        m.submittedAt = uint64(block.timestamp);
        m.contentHash = contentHash;
        ++_stateNonce;
        emit WorkSubmitted(milestoneId, workLink, contentHash, uint64(block.timestamp + reviewPeriod));
    }

    /// @notice Client accepts the submitted work and releases the milestone.
    function approve(uint256 milestoneId) external onlyClient nonReentrant {
        _approve(milestoneId, false);
    }

    /// @notice Freelancer claims a milestone the client did not review in time.
    function claimAfterReview(uint256 milestoneId) external onlyAcceptedFreelancer nonReentrant {
        Milestone storage m = _inState(milestoneId, MilestoneState.Submitted);
        if (block.timestamp <= uint256(m.submittedAt) + reviewPeriod) revert ReviewPeriodActive();
        _approve(milestoneId, true);
    }

    /// @notice Client gives the freelancer more time for a milestone that is not submitted yet.
    function extendDeadline(uint256 milestoneId, uint64 deadline) external onlyClient {
        Milestone storage m = _inState(milestoneId, MilestoneState.Funded);
        if (deadline <= m.deadline || deadline <= block.timestamp) revert InvalidDeadline();
        m.deadline = deadline;
        ++_stateNonce;
        emit DeadlineExtended(milestoneId, deadline);
    }

    /// @notice Client takes back a milestone whose deadline passed without a submission.
    function refundExpired(uint256 milestoneId) external onlyClient nonReentrant {
        if (!accepted) revert NotAccepted();
        Milestone storage m = _inState(milestoneId, MilestoneState.Funded);
        if (block.timestamp <= m.deadline) revert DeadlineNotPassed();
        _refund(milestoneId);
        _closeIfDone();
    }

    // --------------------------------------------------------------- disputes

    /// @notice Client disputes submitted work. Requires exactly `court.arbitrationFee()` in ETH.
    function openDispute(uint256 milestoneId, string calldata reason)
        external
        payable
        onlyClient
        nonReentrant
        returns (uint256 disputeId)
    {
        Milestone storage m = _inState(milestoneId, MilestoneState.Submitted);
        if (block.timestamp > uint256(m.submittedAt) + reviewPeriod) revert ReviewPeriodOver();
        _checkText(reason);

        m.state = MilestoneState.Disputed;
        ++_stateNonce;
        // The court is a trusted, immutable contract and never calls back into the escrow here.
        disputeId = court.createDispute{ value: msg.value }(client, freelancer, milestoneId);
        m.disputeId = disputeId;
        emit DisputeOpened(milestoneId, disputeId, reason);
    }

    /// @notice Either party adds a public statement for the jurors.
    function submitEvidence(uint256 milestoneId, string calldata evidence) external onlyParty {
        _inState(milestoneId, MilestoneState.Disputed);
        _checkText(evidence);
        emit EvidenceSubmitted(milestoneId, msg.sender, evidence);
    }

    /// @inheritdoc IEscrow
    function rule(uint256 milestoneId, Ruling ruling) external nonReentrant {
        if (msg.sender != address(court)) revert OnlyCourt();
        Milestone storage m = _inState(milestoneId, MilestoneState.Disputed);

        uint256 freelancerShare = BPS / 2;
        if (ruling == Ruling.ClientWins) freelancerShare = 0;
        else if (ruling == Ruling.FreelancerWins) freelancerShare = BPS;

        ++_stateNonce;
        _resolve(milestoneId, m, freelancerShare, true);
        _closeIfDone();
    }

    // ------------------------------------------------------------- settlement

    /// @notice Offers to close every Funded or Submitted milestone, paying the freelancer `freelancerBps` of
    ///         each. Zero means cancel with a full refund. Milestones in dispute are not affected.
    function proposeSettlement(uint16 freelancerBps) external onlyParty {
        if (closed) revert AlreadyClosed();
        if (freelancerBps > BPS) revert InvalidBps();
        uint64 nonce = ++_stateNonce;
        _settlement = Settlement(msg.sender, freelancerBps, nonce);
        emit SettlementProposed(msg.sender, freelancerBps, nonce);
    }

    /// @notice Withdraws your own pending offer.
    function withdrawSettlement() external {
        if (_settlement.proposer != msg.sender) revert OnlyParty();
        delete _settlement;
        emit SettlementWithdrawn();
    }

    /// @notice Accepts the other party's offer. Both arguments must match the pending offer, and any change to
    ///         a milestone since the offer was made invalidates it.
    function acceptSettlement(uint64 nonce, uint16 freelancerBps) external onlyParty nonReentrant {
        Settlement memory offer = _settlement;
        if (offer.proposer == address(0) || offer.nonce != nonce || offer.freelancerBps != freelancerBps) {
            revert StaleSettlement();
        }
        if (nonce != _stateNonce) revert StaleSettlement();
        if (offer.proposer == msg.sender) revert OwnSettlement();

        delete _settlement;
        ++_stateNonce;
        emit SettlementAccepted(msg.sender, freelancerBps);

        bool settled;
        uint256 count = _milestones.length;
        for (uint256 i; i < count; ++i) {
            Milestone storage m = _milestones[i];
            if (m.state != MilestoneState.Funded && m.state != MilestoneState.Submitted) continue;
            settled = true;
            if (freelancerBps == 0) _refund(i);
            else _resolve(i, m, freelancerBps, false);
        }
        if (!settled) revert NothingToSettle();
        _closeIfDone();
    }

    // ------------------------------------------------------------- withdrawal

    /// @notice Sends everything credited to the caller to `to`. Choosing another recipient lets contracts that
    ///         cannot receive ETH still collect their money.
    function withdraw(address to) external nonReentrant {
        if (to == address(0) || to == address(this)) revert InvalidRecipient();
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        credits[msg.sender] = 0;
        totalCredits -= amount;
        emit Withdrawn(msg.sender, to, amount);

        address token_ = token;
        if (token_ == address(0)) {
            (bool ok,) = to.call{ value: amount }("");
            if (!ok) revert EthTransferFailed();
        } else {
            IERC20(token_).safeTransfer(to, amount);
        }
    }

    // ------------------------------------------------------------------ views

    function getJob() external view returns (Job memory) {
        return Job({
            client: client,
            freelancer: freelancer,
            token: token,
            treasury: treasury,
            feeBps: feeBps,
            reviewPeriod: reviewPeriod,
            accepted: accepted,
            closed: closed,
            completed: completed,
            lockedAmount: lockedAmount,
            totalCredits: totalCredits
        });
    }

    function getMilestones() external view returns (Milestone[] memory) {
        return _milestones;
    }

    /// @return offer The pending offer.
    /// @return valid False when a milestone changed after the offer was made.
    function getSettlement() external view returns (Settlement memory offer, bool valid) {
        offer = _settlement;
        valid = offer.proposer != address(0) && offer.nonce == _stateNonce && !closed;
    }

    // --------------------------------------------------------------- internal

    function _inState(uint256 milestoneId, MilestoneState expected)
        private
        view
        returns (Milestone storage m)
    {
        if (milestoneId >= _milestones.length) revert InvalidMilestone();
        m = _milestones[milestoneId];
        if (m.state != expected) revert WrongState(m.state);
    }

    function _approve(uint256 milestoneId, bool afterTimeout) private {
        Milestone storage m = _inState(milestoneId, MilestoneState.Submitted);
        m.state = MilestoneState.Approved;
        completed = true;
        ++_stateNonce;
        _release(m.amount, BPS);
        emit MilestoneApproved(milestoneId, afterTimeout);
        _closeIfDone();
    }

    function _resolve(uint256 milestoneId, Milestone storage m, uint256 freelancerShare, bool byCourt)
        private
    {
        m.state = MilestoneState.Resolved;
        completed = true;
        (uint256 toClient, uint256 toFreelancer) = _release(m.amount, freelancerShare);
        emit MilestoneResolved(milestoneId, toClient, toFreelancer, byCourt);
    }

    function _refund(uint256 milestoneId) private {
        Milestone storage m = _milestones[milestoneId];
        m.state = MilestoneState.Refunded;
        ++_stateNonce;
        _release(m.amount, 0);
        emit MilestoneRefunded(milestoneId);
    }

    /// @dev The only place where money leaves `lockedAmount`. The fee is taken from the freelancer's part, so
    ///      refunds are always free. Rounding favours the client on the split and the freelancer on the fee.
    function _release(uint256 amount, uint256 freelancerShare)
        private
        returns (uint256 toClient, uint256 toFreelancer)
    {
        uint256 gross = (amount * freelancerShare) / BPS;
        uint256 fee = (gross * feeBps) / BPS;
        toClient = amount - gross;
        toFreelancer = gross - fee;

        --_openMilestones;
        lockedAmount -= amount;
        totalCredits += amount;
        _credit(client, toClient);
        _credit(freelancer, toFreelancer);
        _credit(treasury, fee);
    }

    function _credit(address account, uint256 amount) private {
        if (amount == 0) return;
        credits[account] += amount;
        emit Credited(account, amount);
    }

    function _closeIfDone() private {
        if (_openMilestones != 0) return;
        closed = true;
        bool completed_ = completed;
        emit JobClosed(completed_);
        // Trusted, immutable contract; cannot revert for a genuine escrow that closes once.
        if (completed_) reputation.recordCompletion(client, freelancer);
    }

    function _checkText(string calldata text) private pure {
        if (bytes(text).length > MAX_TEXT_BYTES) revert TextTooLong();
    }
}
