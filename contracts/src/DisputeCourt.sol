// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuardTransient } from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import { IDisputeCourt, Ruling } from "./interfaces/IDisputeCourt.sol";
import { IEscrow } from "./interfaces/IEscrow.sol";
import { IEscrowFactory } from "./interfaces/IEscrowFactory.sol";
import { IRandomnessConsumer, IRandomnessProvider } from "./interfaces/IRandomness.sol";

/// @title DisputeCourt
/// @notice Staked jurors settle disputed milestones with a commit-reveal vote.
/// @dev There is no owner and every parameter is immutable. Each dispute always reaches a ruling:
///      - 2 or 3 reveals with a majority: the majority wins.
///      - tie, or fewer than MIN_REVEALS reveals: 50/50 split.
///      - no jurors drawn within `drawTimeout`: 50/50 split.
///      `finalize` is open to anyone, so no single account can hold up a payout.
contract DisputeCourt is IDisputeCourt, IRandomnessConsumer, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    enum Phase {
        None,
        Drawing,
        Voting,
        Resolved
    }

    enum Vote {
        None,
        Client,
        Freelancer
    }

    struct Juror {
        uint256 staked;
        uint256 locked;
        /// Position in the pool plus one; zero when not in the pool.
        uint256 poolIndex;
    }

    struct Dispute {
        address escrow;
        Phase phase;
        Ruling ruling;
        uint8 commits;
        uint8 reveals;
        uint8 votesClient;
        uint8 votesFreelancer;
        address client;
        uint64 createdAt;
        address freelancer;
        uint64 commitEndsAt;
        uint64 revealEndsAt;
        uint256 milestoneId;
        uint256 requestId;
        uint256 poolSnapshot;
        address[] jurors;
    }

    struct Ballot {
        bool drawn;
        Vote vote;
        bytes32 commitment;
    }

    uint256 public constant JURORS = 3;
    uint256 public constant MIN_REVEALS = 2;
    /// @dev Bounds the gas used by the randomness callback.
    uint256 private constant MAX_DRAW_ATTEMPTS = 64;

    IERC20 public immutable stakeToken;
    IRandomnessProvider public immutable randomness;
    /// @notice Stake locked per case, and lost in full by a juror who does not reveal.
    uint256 public immutable stakePerCase;
    /// @inheritdoc IDisputeCourt
    uint256 public immutable arbitrationFee;
    uint64 public immutable commitPeriod;
    uint64 public immutable revealPeriod;
    uint64 public immutable drawTimeout;
    address private immutable _deployer;

    /// @notice The only factory whose escrows may open disputes. Set once at deployment.
    IEscrowFactory public factory;
    uint256 public disputeCount;
    /// @notice Randomness requests not answered yet. The juror pool cannot shrink while this is above zero.
    uint256 public pendingDraws;
    /// @notice Slashed stake waiting to be paid to the jurors of a later dispute.
    uint256 public carryOver;

    address[] private _pool;
    mapping(address account => Juror) private _jurors;
    mapping(uint256 disputeId => Dispute) private _disputes;
    mapping(uint256 disputeId => mapping(address juror => Ballot)) private _ballots;
    mapping(uint256 requestId => uint256 disputeId) private _disputeOfRequest;
    /// @notice ETH fees a juror earned, or arbitration fees returned to a client.
    mapping(address account => uint256 amount) public ethCredits;

    event FactorySet(address indexed factory);
    event Staked(address indexed juror, uint256 amount, uint256 totalStaked);
    event Unstaked(address indexed juror, uint256 amount, uint256 totalStaked);
    event DisputeCreated(
        uint256 indexed disputeId,
        address indexed escrow,
        uint256 indexed milestoneId,
        address client,
        address freelancer
    );
    event DrawRequested(uint256 indexed disputeId, uint256 requestId);
    event DrawFailed(uint256 indexed disputeId);
    event JurorsDrawn(uint256 indexed disputeId, address[] jurors, uint64 commitEndsAt, uint64 revealEndsAt);
    event VoteCommitted(uint256 indexed disputeId, address indexed juror);
    event RevealStarted(uint256 indexed disputeId, uint64 revealEndsAt);
    event VoteRevealed(uint256 indexed disputeId, address indexed juror, Vote vote);
    event JurorSlashed(uint256 indexed disputeId, address indexed juror, uint256 amount);
    event JurorRewarded(
        uint256 indexed disputeId, address indexed juror, uint256 ethAmount, uint256 stakeAmount
    );
    event DisputeResolved(uint256 indexed disputeId, Ruling ruling, uint8 votesClient, uint8 votesFreelancer);
    event EthCredited(address indexed account, uint256 amount);
    event EthWithdrawn(address indexed account, address indexed to, uint256 amount);

    error OnlyDeployer();
    error OnlyEscrow();
    error OnlyRandomness();
    error FactoryAlreadySet();
    error ZeroAddress();
    error InvalidConfig();
    error WrongArbitrationFee();
    error StakeTooLow();
    error StakeLocked();
    error DrawPending();
    error WrongPhase();
    error NotReady();
    error NotEnoughJurors();
    error NotJuror();
    error AlreadyCommitted();
    error EmptyCommitment();
    error InvalidVote();
    error AlreadyRevealed();
    error CommitmentMismatch();
    error NothingToWithdraw();
    error InvalidRecipient();
    error EthTransferFailed();

    constructor(
        address stakeToken_,
        address randomness_,
        uint256 stakePerCase_,
        uint256 arbitrationFee_,
        uint64 commitPeriod_,
        uint64 revealPeriod_,
        uint64 drawTimeout_
    ) {
        if (stakeToken_ == address(0) || randomness_ == address(0)) {
            revert ZeroAddress();
        }
        if (stakePerCase_ == 0 || commitPeriod_ == 0 || revealPeriod_ == 0 || drawTimeout_ == 0) {
            revert InvalidConfig();
        }
        stakeToken = IERC20(stakeToken_);
        randomness = IRandomnessProvider(randomness_);
        stakePerCase = stakePerCase_;
        arbitrationFee = arbitrationFee_;
        commitPeriod = commitPeriod_;
        revealPeriod = revealPeriod_;
        drawTimeout = drawTimeout_;
        _deployer = msg.sender;
    }

    /// @notice Links the factory. Callable once, by the deployer, who has no power afterwards.
    function setFactory(address factory_) external {
        if (msg.sender != _deployer) revert OnlyDeployer();
        if (address(factory) != address(0)) revert FactoryAlreadySet();
        if (factory_ == address(0)) revert ZeroAddress();
        factory = IEscrowFactory(factory_);
        emit FactorySet(factory_);
    }

    // --------------------------------------------------------------- staking

    /// @notice Adds stake. An account joins the juror pool once it holds at least `stakePerCase`.
    function stake(uint256 amount) external nonReentrant {
        Juror storage juror = _jurors[msg.sender];
        uint256 total = juror.staked + amount;
        if (amount == 0 || total < stakePerCase) revert StakeTooLow();
        juror.staked = total;
        if (juror.poolIndex == 0) {
            _pool.push(msg.sender);
            juror.poolIndex = _pool.length;
        }
        emit Staked(msg.sender, amount, total);
        stakeToken.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Withdraws stake that is not locked in a case. Blocked while a juror draw is pending, so nobody
    ///         can change the pool after the random number becomes visible.
    function unstake(uint256 amount) external nonReentrant {
        if (pendingDraws != 0) revert DrawPending();
        Juror storage juror = _jurors[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        if (amount > juror.staked - juror.locked) revert StakeLocked();
        juror.staked -= amount;
        _removeIfInactive(msg.sender);
        emit Unstaked(msg.sender, amount, juror.staked);
        stakeToken.safeTransfer(msg.sender, amount);
    }

    // -------------------------------------------------------------- disputes

    /// @inheritdoc IDisputeCourt
    function createDispute(address client, address freelancer, uint256 milestoneId)
        external
        payable
        nonReentrant
        returns (uint256 disputeId)
    {
        if (address(factory) == address(0) || !factory.isEscrow(msg.sender)) revert OnlyEscrow();
        if (msg.value != arbitrationFee) revert WrongArbitrationFee();

        disputeId = ++disputeCount;
        Dispute storage d = _disputes[disputeId];
        d.escrow = msg.sender;
        d.phase = Phase.Drawing;
        d.client = client;
        d.freelancer = freelancer;
        d.milestoneId = milestoneId;
        d.createdAt = uint64(block.timestamp);
        emit DisputeCreated(disputeId, msg.sender, milestoneId, client, freelancer);

        // A small pool or a failing provider must not stop the client from disputing in time.
        if (_pool.length >= JURORS) _requestDraw(disputeId);
        else emit DrawFailed(disputeId);
    }

    /// @notice Asks for jurors again after a draw failed. Not possible while a request is pending, so a known
    ///         random number can never be thrown away for a better one.
    function retryDraw(uint256 disputeId) external nonReentrant {
        Dispute storage d = _disputes[disputeId];
        if (d.phase != Phase.Drawing) revert WrongPhase();
        if (d.requestId != 0) revert DrawPending();
        if (_pool.length < JURORS) revert NotEnoughJurors();
        _requestDraw(disputeId);
    }

    /// @inheritdoc IRandomnessConsumer
    function fulfillRandomness(uint256 requestId, uint256 randomWord) external nonReentrant {
        if (msg.sender != address(randomness)) revert OnlyRandomness();
        uint256 disputeId = _disputeOfRequest[requestId];
        // Unknown or expired request: the dispute was already settled by timeout.
        if (disputeId == 0) return;

        delete _disputeOfRequest[requestId];
        --pendingDraws;
        Dispute storage d = _disputes[disputeId];
        d.requestId = 0;

        address[] memory drawn = _selectJurors(d, randomWord);
        if (drawn.length == 0) {
            emit DrawFailed(disputeId);
            return;
        }

        for (uint256 i; i < JURORS; ++i) {
            _jurors[drawn[i]].locked += stakePerCase;
            _ballots[disputeId][drawn[i]].drawn = true;
        }
        d.jurors = drawn;
        d.phase = Phase.Voting;
        d.commitEndsAt = uint64(block.timestamp) + commitPeriod;
        d.revealEndsAt = d.commitEndsAt + revealPeriod;
        emit JurorsDrawn(disputeId, drawn, d.commitEndsAt, d.revealEndsAt);
    }

    /// @notice Commits a hidden vote. Use `hashVote` to build the commitment.
    function commitVote(uint256 disputeId, bytes32 commitment) external {
        Dispute storage d = _disputes[disputeId];
        if (d.phase != Phase.Voting || block.timestamp >= d.commitEndsAt) revert WrongPhase();
        Ballot storage ballot = _ballots[disputeId][msg.sender];
        if (!ballot.drawn) revert NotJuror();
        if (ballot.commitment != bytes32(0)) revert AlreadyCommitted();
        if (commitment == bytes32(0)) revert EmptyCommitment();

        ballot.commitment = commitment;
        emit VoteCommitted(disputeId, msg.sender);

        // Nothing left to wait for once everyone has committed: open the reveal phase now.
        if (++d.commits == JURORS) {
            d.commitEndsAt = uint64(block.timestamp);
            d.revealEndsAt = uint64(block.timestamp) + revealPeriod;
            emit RevealStarted(disputeId, d.revealEndsAt);
        }
    }

    /// @notice Reveals a committed vote. The commitment includes the juror's address, so a copied commitment
    ///         cannot be opened by the copier.
    function revealVote(uint256 disputeId, Vote vote, bytes32 salt) external {
        Dispute storage d = _disputes[disputeId];
        if (d.phase != Phase.Voting || block.timestamp < d.commitEndsAt || block.timestamp >= d.revealEndsAt)
        {
            revert WrongPhase();
        }
        if (vote == Vote.None) revert InvalidVote();
        Ballot storage ballot = _ballots[disputeId][msg.sender];
        if (!ballot.drawn) revert NotJuror();
        if (ballot.vote != Vote.None) revert AlreadyRevealed();
        if (ballot.commitment != hashVote(disputeId, msg.sender, vote, salt)) revert CommitmentMismatch();

        ballot.vote = vote;
        ++d.reveals;
        if (vote == Vote.Client) ++d.votesClient;
        else ++d.votesFreelancer;
        emit VoteRevealed(disputeId, msg.sender, vote);
    }

    /// @notice Settles a dispute whose vote is over or whose draw timed out. Anyone can call this.
    function finalize(uint256 disputeId) external nonReentrant {
        Dispute storage d = _disputes[disputeId];
        if (!_isFinalizable(d)) revert NotReady();

        Ruling ruling = Ruling.Split;
        if (d.reveals >= MIN_REVEALS && d.votesClient != d.votesFreelancer) {
            ruling = d.votesClient > d.votesFreelancer ? Ruling.ClientWins : Ruling.FreelancerWins;
        }
        d.phase = Phase.Resolved;
        d.ruling = ruling;

        if (d.requestId != 0) {
            delete _disputeOfRequest[d.requestId];
            d.requestId = 0;
            --pendingDraws;
        }
        _settleJurors(disputeId, d, ruling);
        emit DisputeResolved(disputeId, ruling, d.votesClient, d.votesFreelancer);

        // Last, after all state changes. The escrow only updates its own books and pays nobody directly.
        IEscrow(d.escrow).rule(d.milestoneId, ruling);
    }

    /// @notice Sends the caller's ETH credits to `to`.
    function withdrawEth(address to) external nonReentrant {
        if (to == address(0) || to == address(this)) revert InvalidRecipient();
        uint256 amount = ethCredits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        ethCredits[msg.sender] = 0;
        emit EthWithdrawn(msg.sender, to, amount);
        (bool ok,) = to.call{ value: amount }("");
        if (!ok) revert EthTransferFailed();
    }

    // ----------------------------------------------------------------- views

    /// @notice Commitment for `commitVote`. Compute it off-chain; an RPC provider would see the vote.
    function hashVote(uint256 disputeId, address juror, Vote vote, bytes32 salt)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(disputeId, juror, vote, salt));
    }

    function getDispute(uint256 disputeId) external view returns (Dispute memory) {
        return _disputes[disputeId];
    }

    function getBallot(uint256 disputeId, address juror) external view returns (Ballot memory) {
        return _ballots[disputeId][juror];
    }

    function getJuror(address account) external view returns (Juror memory) {
        return _jurors[account];
    }

    function poolSize() external view returns (uint256) {
        return _pool.length;
    }

    function isFinalizable(uint256 disputeId) external view returns (bool) {
        return _isFinalizable(_disputes[disputeId]);
    }

    // -------------------------------------------------------------- internal

    function _isFinalizable(Dispute storage d) private view returns (bool) {
        if (d.phase == Phase.Drawing) return block.timestamp >= uint256(d.createdAt) + drawTimeout;
        if (d.phase != Phase.Voting || block.timestamp < d.commitEndsAt) return false;
        // Everyone who committed has revealed, or the reveal period is over.
        return d.reveals == d.commits || block.timestamp >= d.revealEndsAt;
    }

    function _requestDraw(uint256 disputeId) private {
        try randomness.requestRandomness() returns (uint256 requestId) {
            Dispute storage d = _disputes[disputeId];
            d.requestId = requestId;
            d.poolSnapshot = _pool.length;
            _disputeOfRequest[requestId] = disputeId;
            ++pendingDraws;
            emit DrawRequested(disputeId, requestId);
        } catch {
            emit DrawFailed(disputeId);
        }
    }

    /// @dev Samples the pool as it was when randomness was requested. Later stakers sit past `poolSnapshot`
    ///      and cannot be drawn. Returns an empty array when three eligible jurors were not found.
    function _selectJurors(Dispute storage d, uint256 randomWord) private view returns (address[] memory) {
        address[] memory drawn = new address[](JURORS);
        uint256 found;
        uint256 size = d.poolSnapshot;
        address client = d.client;
        address freelancer = d.freelancer;

        for (uint256 i; i < MAX_DRAW_ATTEMPTS; ++i) {
            address candidate = _pool[uint256(keccak256(abi.encode(randomWord, i))) % size];
            if (candidate == client || candidate == freelancer) continue;
            if (candidate == drawn[0] || candidate == drawn[1]) continue;
            Juror storage juror = _jurors[candidate];
            if (juror.staked - juror.locked < stakePerCase) continue;
            drawn[found] = candidate;
            if (++found == JURORS) return drawn;
        }
        return new address[](0);
    }

    /// @dev Unlocks every juror, slashes those who did not reveal, and pays the winning side. When there is no
    ///      majority, everyone who revealed is paid. When nobody revealed, the client gets the fee back and the
    ///      slashed stake waits for a later dispute.
    function _settleJurors(uint256 disputeId, Dispute storage d, Ruling ruling) private {
        uint256 count = d.jurors.length;
        uint256 slashed = carryOver;
        uint256 winners;

        for (uint256 i; i < count; ++i) {
            address account = d.jurors[i];
            Juror storage juror = _jurors[account];
            Vote vote = _ballots[disputeId][account].vote;
            juror.locked -= stakePerCase;
            if (vote == Vote.None) {
                juror.staked -= stakePerCase;
                slashed += stakePerCase;
                emit JurorSlashed(disputeId, account, stakePerCase);
                if (pendingDraws == 0) _removeIfInactive(account);
            } else if (_isWinner(vote, ruling)) {
                ++winners;
            }
        }

        if (winners == 0) {
            carryOver = slashed;
            _creditEth(d.client, arbitrationFee);
            return;
        }

        uint256 stakeShare = slashed / winners;
        uint256 ethShare = arbitrationFee / winners;
        carryOver = slashed - stakeShare * winners;
        for (uint256 i; i < count; ++i) {
            address account = d.jurors[i];
            if (!_isWinner(_ballots[disputeId][account].vote, ruling)) continue;
            _jurors[account].staked += stakeShare;
            _creditEth(account, ethShare);
            emit JurorRewarded(disputeId, account, ethShare, stakeShare);
        }
        _creditEth(d.client, arbitrationFee - ethShare * winners);
    }

    function _isWinner(Vote vote, Ruling ruling) private pure returns (bool) {
        if (vote == Vote.None) return false;
        if (ruling == Ruling.ClientWins) return vote == Vote.Client;
        if (ruling == Ruling.FreelancerWins) return vote == Vote.Freelancer;
        return true;
    }

    function _creditEth(address account, uint256 amount) private {
        if (amount == 0) return;
        ethCredits[account] += amount;
        emit EthCredited(account, amount);
    }

    /// @dev Swap-and-pop. Only called while no draw is pending, because it reorders the pool.
    function _removeIfInactive(address account) private {
        Juror storage juror = _jurors[account];
        if (juror.poolIndex == 0 || juror.staked >= stakePerCase) return;
        uint256 index = juror.poolIndex - 1;
        address last = _pool[_pool.length - 1];
        _pool[index] = last;
        _jurors[last].poolIndex = index + 1;
        juror.poolIndex = 0;
        _pool.pop();
    }
}
