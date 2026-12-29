// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { CommonBase } from "forge-std/Base.sol";
import { StdCheats } from "forge-std/StdCheats.sol";
import { StdUtils } from "forge-std/StdUtils.sol";

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import { MockRandomness } from "../../src/randomness/MockRandomness.sol";
import { TestToken } from "../../src/tokens/TestToken.sol";

/// @dev Plays random but plausible moves on several ETH and token jobs at once and keeps its own books.
contract Handler is CommonBase, StdCheats, StdUtils {
    uint256 private constant MAX_JOBS = 10;
    bytes32 private constant SALT = "salt";

    EscrowFactory public immutable factory;
    DisputeCourt public immutable court;
    MockRandomness public immutable randomness;
    TestToken public immutable usdc;
    TestToken public immutable tlj;
    address public immutable treasury;

    address[] public parties;
    address[] public jurors;
    Escrow[] public escrows;

    mapping(Escrow => uint256) public deposited;
    mapping(Escrow => uint256) public withdrawn;
    /// @dev How often each milestone entered a final state. Must never exceed one.
    mapping(Escrow => mapping(uint256 => uint256)) public timesClosed;
    mapping(Escrow => mapping(uint256 => IEscrow.MilestoneState)) private _lastState;
    mapping(bytes32 => uint256) public calls;

    constructor(
        EscrowFactory factory_,
        DisputeCourt court_,
        MockRandomness randomness_,
        TestToken usdc_,
        TestToken tlj_,
        address treasury_
    ) {
        factory = factory_;
        court = court_;
        randomness = randomness_;
        usdc = usdc_;
        tlj = tlj_;
        treasury = treasury_;
        for (uint256 i; i < 4; ++i) {
            parties.push(makeAddr(string.concat("party", vm.toString(i))));
        }
        for (uint256 i; i < 6; ++i) {
            address juror = makeAddr(string.concat("inv-juror", vm.toString(i)));
            jurors.push(juror);
            _stake(juror);
        }
    }

    function escrowCount() external view returns (uint256) {
        return escrows.length;
    }

    /// @dev Counts successful actions, so a run can be checked for depth.
    modifier track(bytes32 name) {
        _;
        ++calls[name];
    }

    /// @dev Records the milestone transitions of the one escrow an action touched.
    function _record(Escrow escrow) private {
        IEscrow.Milestone[] memory ms = escrow.getMilestones();
        for (uint256 j; j < ms.length; ++j) {
            IEscrow.MilestoneState before = _lastState[escrow][j];
            if (ms[j].state == before) continue;
            if (_isFinal(before)) ++timesClosed[escrow][j];
            if (_isFinal(ms[j].state)) ++timesClosed[escrow][j];
            _lastState[escrow][j] = ms[j].state;
        }
    }

    function _isFinal(IEscrow.MilestoneState s) private pure returns (bool) {
        return s == IEscrow.MilestoneState.Approved || s == IEscrow.MilestoneState.Resolved
            || s == IEscrow.MilestoneState.Refunded;
    }

    /// @dev Random escrow and milestone in state `wanted`, so that most calls do something useful.
    function _find(uint256 seed, IEscrow.MilestoneState wanted)
        private
        view
        returns (Escrow escrow, uint256 milestone)
    {
        uint256 n = escrows.length;
        for (uint256 i; i < n; ++i) {
            escrow = escrows[addmod(seed, i, n)];
            IEscrow.Milestone[] memory ms = escrow.getMilestones();
            for (uint256 j; j < ms.length; ++j) {
                milestone = addmod(seed >> 128, j, ms.length);
                if (ms[milestone].state == wanted) return (escrow, milestone);
            }
        }
        revert("nothing in this state");
    }

    function _findDispute(uint256 seed, DisputeCourt.Phase wanted) private view returns (uint256 id) {
        uint256 n = court.disputeCount();
        for (uint256 i; i < n; ++i) {
            id = 1 + addmod(seed, i, n);
            if (court.getDispute(id).phase == wanted) return id;
        }
        revert("nothing in this phase");
    }

    // ------------------------------------------------------------------ jobs

    function createJob(uint256 seed, uint96 amount, uint8 count, bool useToken) external track("createJob") {
        require(escrows.length < MAX_JOBS, "enough jobs");
        uint256 n = bound(count, 1, 4);
        uint256 each = bound(amount, 1, 1e24);
        address client = parties[seed % 4];

        EscrowFactory.JobParams memory p;
        p.freelancer = parties[(seed + 1) % 4];
        p.reviewPeriod = 1 days;
        p.maxFeeBps = 500;
        p.metadata = "{}";
        p.amounts = new uint256[](n);
        p.deadlines = new uint64[](n);
        uint256 total;
        for (uint256 i; i < n; ++i) {
            p.amounts[i] = each + i;
            p.deadlines[i] = uint64(block.timestamp + (i + 1) * 4 days);
            total += each + i;
        }

        Escrow escrow;
        if (useToken) {
            p.token = address(usdc);
            deal(address(usdc), client, total);
            vm.startPrank(client);
            usdc.approve(address(factory), total);
            escrow = Escrow(factory.createJob(p));
            vm.stopPrank();
        } else {
            vm.deal(client, total);
            vm.prank(client);
            escrow = Escrow(factory.createJob{ value: total }(p));
        }
        escrows.push(escrow);
        deposited[escrow] = total;

        // Most jobs are accepted at once so the run spends its time on the interesting states.
        if (seed % 8 != 0) {
            vm.prank(p.freelancer);
            escrow.acceptJob();
        }
    }

    function cancel(uint256 seed) external track("cancel") {
        (Escrow escrow,) = _find(seed, IEscrow.MilestoneState.Funded);
        vm.prank(escrow.client());
        escrow.cancelUnaccepted();
        _record(escrow);
    }

    function submit(uint256 seed) external track("submit") {
        (Escrow escrow, uint256 id) = _find(seed, IEscrow.MilestoneState.Funded);
        // Single-call pranks: an open startPrank would survive a revert and leak into the next action.
        address freelancer = escrow.freelancer();
        if (!escrow.accepted()) {
            vm.prank(freelancer);
            escrow.acceptJob();
        }
        vm.prank(freelancer);
        escrow.submitWork(id, "link", "hash");
        _record(escrow);
    }

    function approve(uint256 seed) external track("approve") {
        (Escrow escrow, uint256 id) = _find(seed, IEscrow.MilestoneState.Submitted);
        vm.prank(escrow.client());
        escrow.approve(id);
        _record(escrow);
    }

    function claim(uint256 seed) external track("claim") {
        (Escrow escrow, uint256 id) = _find(seed, IEscrow.MilestoneState.Submitted);
        if (seed % 2 == 0) skip(1 days + 1);
        vm.prank(escrow.freelancer());
        escrow.claimAfterReview(id);
        _record(escrow);
    }

    function refund(uint256 seed) external track("refund") {
        (Escrow escrow, uint256 id) = _find(seed, IEscrow.MilestoneState.Funded);
        vm.prank(escrow.client());
        escrow.refundExpired(id);
        _record(escrow);
    }

    function settle(uint256 seed, uint16 bps, bool clientFirst) external track("settle") {
        require(seed % 4 == 0, "settlements end jobs early, keep them rare");
        (Escrow escrow,) = _find(seed, IEscrow.MilestoneState.Funded);
        bps = uint16(bound(bps, 0, 10_000));
        (address a, address b) = (escrow.client(), escrow.freelancer());
        if (!clientFirst) (a, b) = (b, a);
        vm.prank(a);
        escrow.proposeSettlement(bps);
        (Escrow.Settlement memory offer,) = escrow.getSettlement();
        vm.prank(b);
        escrow.acceptSettlement(offer.nonce, bps);
        _record(escrow);
    }

    function withdraw(uint256 seed, uint8 who) external track("withdraw") {
        Escrow escrow;
        address account;
        uint256 amount;
        for (uint256 i; i < escrows.length * 5 && amount == 0; ++i) {
            escrow = escrows[addmod(seed, i / 5, escrows.length)];
            uint256 index = (uint256(who) + i) % 5;
            account = index == 4 ? treasury : parties[index];
            amount = escrow.credits(account);
        }
        vm.prank(account);
        escrow.withdraw(account);
        withdrawn[escrow] += amount;
        _record(escrow);
    }

    // ----------------------------------------------------------------- court

    function dispute(uint256 seed) external track("dispute") {
        (Escrow escrow, uint256 id) = _find(seed, IEscrow.MilestoneState.Submitted);
        address client = escrow.client();
        uint256 fee = court.arbitrationFee();
        vm.deal(client, client.balance + fee);
        vm.prank(client);
        uint256 disputeId = escrow.openDispute{ value: fee }(id, "reason");
        _record(escrow);
        // Randomness usually arrives soon; sometimes it stays pending for other actions to race with.
        uint256 requestId = court.getDispute(disputeId).requestId;
        if (seed % 3 != 0 && requestId != 0) randomness.fulfillWith(requestId, seed);
    }

    function draw(uint256 seed) external track("draw") {
        randomness.fulfillWith(
            court.getDispute(_findDispute(seed, DisputeCourt.Phase.Drawing)).requestId, seed
        );
    }

    function retryDraw(uint256 seed) external track("retryDraw") {
        court.retryDraw(_findDispute(seed, DisputeCourt.Phase.Drawing));
    }

    /// @dev `votes` holds two bits per juror: skip, client, freelancer, or commit without revealing.
    function vote(uint256 seed, uint8 votes) external track("vote") {
        uint256 id = _findDispute(seed, DisputeCourt.Phase.Voting);
        DisputeCourt.Dispute memory d = court.getDispute(id);
        require(d.phase == DisputeCourt.Phase.Voting && d.commits == 0, "not voting");
        for (uint256 i; i < 3; ++i) {
            uint256 choice = (votes >> (2 * i)) & 3;
            if (choice == 0) continue;
            bytes32 commitment = court.hashVote(id, d.jurors[i], _voteOf(choice), SALT);
            vm.prank(d.jurors[i]);
            court.commitVote(id, commitment);
        }
        vm.warp(court.getDispute(id).commitEndsAt);
        for (uint256 i; i < 3; ++i) {
            uint256 choice = (votes >> (2 * i)) & 3;
            if (choice == 0 || choice == 3) continue;
            vm.prank(d.jurors[i]);
            court.revealVote(id, _voteOf(choice), SALT);
        }
    }

    function finalize(uint256 seed) external track("finalize") {
        // Usually a voted case; sometimes one whose draw may have timed out.
        uint256 id =
            _findDispute(seed, seed % 4 == 0 ? DisputeCourt.Phase.Drawing : DisputeCourt.Phase.Voting);
        court.finalize(id);
        _record(Escrow(court.getDispute(id).escrow));
    }

    function withdrawJurorEth(uint256 seed) external track("withdrawJurorEth") {
        address juror;
        for (uint256 i; i < jurors.length; ++i) {
            juror = jurors[addmod(seed, i, jurors.length)];
            if (court.ethCredits(juror) != 0) break;
        }
        vm.prank(juror);
        court.withdrawEth(juror);
    }

    function restake(uint256 seed) external track("restake") {
        _stake(jurors[seed % jurors.length]);
    }

    function unstake(uint256 seed) external track("unstake") {
        require(seed % 4 == 0, "jurors mostly stay");
        address juror = jurors[seed % jurors.length];
        DisputeCourt.Juror memory j = court.getJuror(juror);
        vm.prank(juror);
        court.unstake(j.staked - j.locked);
    }

    function warp(uint32 by) external track("warp") {
        skip(bound(by, 1 hours, 1 days));
    }

    function _voteOf(uint256 choice) private pure returns (DisputeCourt.Vote) {
        return choice == 2 ? DisputeCourt.Vote.Freelancer : DisputeCourt.Vote.Client;
    }

    function _stake(address juror) private {
        uint256 amount = court.stakePerCase();
        deal(address(tlj), juror, amount);
        vm.startPrank(juror);
        tlj.approve(address(court), amount);
        court.stake(amount);
        vm.stopPrank();
    }
}
