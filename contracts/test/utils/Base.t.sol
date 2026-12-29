// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Test } from "forge-std/Test.sol";

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { Reputation } from "../../src/Reputation.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import { MockRandomness } from "../../src/randomness/MockRandomness.sol";
import { TestToken } from "../../src/tokens/TestToken.sol";

/// @dev Deploys the whole system and offers helpers for the common steps of a job.
abstract contract Base is Test {
    uint256 internal constant STAKE = 100e18;
    uint256 internal constant ARB_FEE = 0.01 ether;
    uint64 internal constant COMMIT = 1 days;
    uint64 internal constant REVEAL = 1 days;
    uint64 internal constant DRAW_TIMEOUT = 3 days;
    uint32 internal constant REVIEW = 3 days;
    uint16 internal constant FEE_BPS = 100;
    bytes32 internal constant HASH = keccak256("work");
    bytes32 internal constant SALT = keccak256("salt");

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal client = makeAddr("client");
    address internal freelancer = makeAddr("freelancer");
    address internal stranger = makeAddr("stranger");
    address[] internal jurors;

    TestToken internal tlj;
    TestToken internal usdc;
    MockRandomness internal randomness;
    DisputeCourt internal court;
    EscrowFactory internal factory;
    Reputation internal reputation;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        tlj = new TestToken("TrustLance Juror", "TLJ", 18, 1000e18);
        usdc = new TestToken("Mock USD", "mUSD", 6, 10_000e6);
        randomness = new MockRandomness();
        court = new DisputeCourt(
            address(tlj), address(randomness), STAKE, ARB_FEE, COMMIT, REVEAL, DRAW_TIMEOUT
        );
        factory = new EscrowFactory(owner, treasury, address(court), FEE_BPS);
        court.setFactory(address(factory));
        reputation = factory.reputation();

        vm.prank(owner);
        factory.setTokenAllowed(address(usdc), true);

        vm.deal(client, 1000 ether);
        vm.deal(freelancer, 1 ether);
        vm.deal(stranger, 1 ether);
    }

    // ------------------------------------------------------------- job helpers

    function _params(uint256 count, uint256 amount) internal view returns (EscrowFactory.JobParams memory p) {
        p.freelancer = freelancer;
        p.reviewPeriod = REVIEW;
        p.maxFeeBps = FEE_BPS;
        p.metadata = '{"title":"Test job"}';
        p.amounts = new uint256[](count);
        p.deadlines = new uint64[](count);
        for (uint256 i; i < count; ++i) {
            p.amounts[i] = amount;
            p.deadlines[i] = uint64(block.timestamp + (i + 1) * 7 days);
        }
    }

    function _createEthJob(uint256 count, uint256 amount) internal returns (Escrow) {
        EscrowFactory.JobParams memory p = _params(count, amount);
        vm.prank(client);
        return Escrow(factory.createJob{ value: count * amount }(p));
    }

    function _createTokenJob(uint256 count, uint256 amount) internal returns (Escrow) {
        EscrowFactory.JobParams memory p = _params(count, amount);
        p.token = address(usdc);
        deal(address(usdc), client, count * amount);
        vm.startPrank(client);
        usdc.approve(address(factory), count * amount);
        Escrow escrow = Escrow(factory.createJob(p));
        vm.stopPrank();
        return escrow;
    }

    function _activeJob(uint256 count, uint256 amount) internal returns (Escrow escrow) {
        escrow = _createEthJob(count, amount);
        vm.prank(freelancer);
        escrow.acceptJob();
    }

    function _submit(Escrow escrow, uint256 id) internal {
        vm.prank(freelancer);
        escrow.submitWork(id, "https://example.com/work", HASH);
    }

    function _submittedJob(uint256 count, uint256 amount) internal returns (Escrow escrow) {
        escrow = _activeJob(count, amount);
        _submit(escrow, 0);
    }

    function _dispute(Escrow escrow, uint256 id) internal returns (uint256 disputeId) {
        vm.prank(client);
        disputeId = escrow.openDispute{ value: ARB_FEE }(id, "Not what we agreed");
    }

    function _state(Escrow escrow, uint256 id) internal view returns (IEscrow.MilestoneState) {
        return escrow.getMilestones()[id].state;
    }

    function _assertState(Escrow escrow, uint256 id, IEscrow.MilestoneState expected) internal view {
        assertEq(uint8(_state(escrow, id)), uint8(expected), "milestone state");
    }

    // ----------------------------------------------------------- court helpers

    function _addJurors(uint256 count) internal {
        for (uint256 i; i < count; ++i) {
            address juror = makeAddr(string.concat("juror", vm.toString(jurors.length)));
            jurors.push(juror);
            _stake(juror, STAKE);
        }
    }

    function _stake(address juror, uint256 amount) internal {
        deal(address(tlj), juror, tlj.balanceOf(juror) + amount);
        vm.startPrank(juror);
        tlj.approve(address(court), amount);
        court.stake(amount);
        vm.stopPrank();
    }

    function _draw(uint256 disputeId) internal returns (address[] memory) {
        randomness.fulfillWith(court.getDispute(disputeId).requestId, uint256(keccak256("seed")));
        return court.getDispute(disputeId).jurors;
    }

    /// @dev Opens a dispute on milestone 0 of a fresh one-ether job and draws its jurors.
    function _openedDispute() internal returns (Escrow escrow, uint256 disputeId, address[] memory drawn) {
        if (court.poolSize() < 5) _addJurors(5);
        escrow = _submittedJob(1, 1 ether);
        disputeId = _dispute(escrow, 0);
        drawn = _draw(disputeId);
    }

    function _commit(uint256 disputeId, address juror, DisputeCourt.Vote vote) internal {
        bytes32 commitment = court.hashVote(disputeId, juror, vote, SALT);
        vm.prank(juror);
        court.commitVote(disputeId, commitment);
    }

    function _reveal(uint256 disputeId, address juror, DisputeCourt.Vote vote) internal {
        vm.prank(juror);
        court.revealVote(disputeId, vote, SALT);
    }

    /// @dev All three jurors commit and reveal the given votes, then anyone finalizes.
    function _vote(
        uint256 disputeId,
        address[] memory drawn,
        DisputeCourt.Vote a,
        DisputeCourt.Vote b,
        DisputeCourt.Vote c
    ) internal {
        DisputeCourt.Vote[3] memory votes = [a, b, c];
        for (uint256 i; i < 3; ++i) {
            _commit(disputeId, drawn[i], votes[i]);
        }
        for (uint256 i; i < 3; ++i) {
            _reveal(disputeId, drawn[i], votes[i]);
        }
        court.finalize(disputeId);
    }
}
