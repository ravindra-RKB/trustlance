// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { Ruling } from "../../src/interfaces/IDisputeCourt.sol";
import { Base } from "../utils/Base.t.sol";

contract FuzzTest is Base {
    function _jobWithFee(uint256 amount, uint16 fee) private returns (Escrow escrow) {
        vm.prank(owner);
        factory.setFee(fee);
        EscrowFactory.JobParams memory p = _params(1, amount);
        p.maxFeeBps = fee;
        vm.deal(client, amount + ARB_FEE);
        vm.prank(client);
        escrow = Escrow(factory.createJob{ value: amount }(p));
        vm.prank(freelancer);
        escrow.acceptJob();
        _submit(escrow, 0);
    }

    /// @dev Approval pays out the exact amount, and the fee never exceeds the hard maximum.
    function testFuzz_Approve_ConservesMoney(uint256 amount, uint16 fee) public {
        amount = bound(amount, 1, 1e30);
        fee = uint16(bound(fee, 0, factory.MAX_FEE_BPS()));
        Escrow escrow = _jobWithFee(amount, fee);
        vm.prank(client);
        escrow.approve(0);

        uint256 paidFee = escrow.credits(treasury);
        assertEq(escrow.credits(freelancer) + paidFee, amount);
        assertLe(paidFee, amount * 500 / 10_000);
        assertEq(escrow.lockedAmount(), 0);
        assertEq(escrow.totalCredits(), amount);
    }

    function testFuzz_Settlement_ConservesMoney(uint256 amount, uint16 fee, uint16 share) public {
        amount = bound(amount, 1, 1e30);
        fee = uint16(bound(fee, 0, 500));
        share = uint16(bound(share, 0, 10_000));
        Escrow escrow = _jobWithFee(amount, fee);
        vm.prank(client);
        escrow.proposeSettlement(share);
        (Escrow.Settlement memory offer,) = escrow.getSettlement();
        vm.prank(freelancer);
        escrow.acceptSettlement(offer.nonce, share);

        uint256 toClient = escrow.credits(client);
        assertEq(toClient + escrow.credits(freelancer) + escrow.credits(treasury), amount);
        assertGe(toClient, amount * (10_000 - share) / 10_000);
        assertEq(address(escrow).balance, amount);
    }

    /// @dev Any combination of votes, including juries that do not show up, ends in a full payout.
    function testFuzz_Dispute_AlwaysPaysOutInFull(uint8[3] memory choices, uint256 seed) public {
        _addJurors(6);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        randomness.fulfillWith(court.getDispute(id).requestId, seed);
        address[] memory drawn = court.getDispute(id).jurors;
        assertEq(drawn.length, 3);

        // 0: no commit, 1: client, 2: freelancer, 3: commits but never reveals.
        uint256 forClient;
        uint256 forFreelancer;
        for (uint256 i; i < 3; ++i) {
            choices[i] = choices[i] % 4;
            if (choices[i] == 0) continue;
            _commit(id, drawn[i], choices[i] == 2 ? DisputeCourt.Vote.Freelancer : DisputeCourt.Vote.Client);
        }
        vm.warp(court.getDispute(id).commitEndsAt);
        for (uint256 i; i < 3; ++i) {
            if (choices[i] == 1) {
                _reveal(id, drawn[i], DisputeCourt.Vote.Client);
                ++forClient;
            } else if (choices[i] == 2) {
                _reveal(id, drawn[i], DisputeCourt.Vote.Freelancer);
                ++forFreelancer;
            }
        }
        vm.warp(court.getDispute(id).revealEndsAt);
        court.finalize(id);

        Ruling expected = Ruling.Split;
        if (forClient + forFreelancer >= 2 && forClient != forFreelancer) {
            expected = forClient > forFreelancer ? Ruling.ClientWins : Ruling.FreelancerWins;
        }
        assertEq(uint8(court.getDispute(id).ruling), uint8(expected));
        assertEq(escrow.credits(client) + escrow.credits(freelancer) + escrow.credits(treasury), 1 ether);

        // Juror money is conserved too.
        uint256 staked;
        uint256 eth = court.ethCredits(client);
        for (uint256 i; i < jurors.length; ++i) {
            staked += court.getJuror(jurors[i]).staked;
            eth += court.ethCredits(jurors[i]);
            assertEq(court.getJuror(jurors[i]).locked, 0);
        }
        assertEq(staked + court.carryOver(), tlj.balanceOf(address(court)));
        assertEq(eth, ARB_FEE);
    }

    /// @dev Drawn jurors are always three different eligible people and never a party.
    function testFuzz_Draw_IsValid(uint256 seed, uint8 poolExtra) public {
        _stake(client, STAKE);
        _stake(freelancer, STAKE);
        _addJurors(3 + uint256(poolExtra) % 10);
        uint256 id = _dispute(_submittedJob(1, 1 ether), 0);
        randomness.fulfillWith(court.getDispute(id).requestId, seed);
        address[] memory drawn = court.getDispute(id).jurors;
        if (drawn.length == 0) return; // Astronomically unlikely; the draw can be retried.
        for (uint256 i; i < 3; ++i) {
            assertTrue(drawn[i] != client && drawn[i] != freelancer);
            assertTrue(drawn[i] != drawn[(i + 1) % 3]);
            assertEq(court.getJuror(drawn[i]).locked, STAKE);
        }
    }

    /// @dev Disputing and claiming are never possible at the same moment, and one of them always is.
    function testFuzz_ReviewWindow_HasNoGapOrOverlap(uint256 elapsed) public {
        elapsed = bound(elapsed, 0, 60 days);
        Escrow escrow = _submittedJob(1, 1 ether);
        skip(elapsed);

        uint256 snapshot = vm.snapshotState();
        vm.prank(freelancer);
        (bool claimed,) = address(escrow).call(abi.encodeCall(Escrow.claimAfterReview, (0)));
        vm.revertToState(snapshot);
        vm.prank(client);
        (bool disputed,) =
            address(escrow).call{ value: ARB_FEE }(abi.encodeCall(Escrow.openDispute, (0, "reason")));
        assertTrue(claimed != disputed);
        assertEq(disputed, elapsed <= REVIEW);
    }

    function testFuzz_Commitment_OnlyOpensWithTheSameVoteAndSalt(bytes32 salt, bytes32 wrongSalt) public {
        vm.assume(salt != wrongSalt);
        (, uint256 id, address[] memory drawn) = _openedDispute();
        bytes32 commitment = court.hashVote(id, drawn[0], DisputeCourt.Vote.Client, salt);
        vm.startPrank(drawn[0]);
        court.commitVote(id, commitment);
        skip(COMMIT);
        vm.expectRevert(DisputeCourt.CommitmentMismatch.selector);
        court.revealVote(id, DisputeCourt.Vote.Client, wrongSalt);
        vm.expectRevert(DisputeCourt.CommitmentMismatch.selector);
        court.revealVote(id, DisputeCourt.Vote.Freelancer, salt);
        court.revealVote(id, DisputeCourt.Vote.Client, salt);
        vm.stopPrank();
    }
}
