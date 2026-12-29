// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { IRandomnessProvider } from "../../src/interfaces/IRandomness.sol";
import { Ruling } from "../../src/interfaces/IDisputeCourt.sol";
import { Base } from "../utils/Base.t.sol";

contract DisputeCourtTest is Base {
    DisputeCourt.Vote private constant NONE = DisputeCourt.Vote.None;
    DisputeCourt.Vote private constant FOR_CLIENT = DisputeCourt.Vote.Client;
    DisputeCourt.Vote private constant FOR_FREELANCER = DisputeCourt.Vote.Freelancer;

    function _assertRuling(uint256 id, Ruling expected) private view {
        assertEq(uint8(court.getDispute(id).ruling), uint8(expected), "ruling");
        assertEq(uint8(court.getDispute(id).phase), uint8(DisputeCourt.Phase.Resolved), "phase");
    }

    // ---------------------------------------------------------- configuration

    function test_Constructor_RejectsBadConfiguration() public {
        vm.expectRevert(DisputeCourt.ZeroAddress.selector);
        new DisputeCourt(address(0), address(randomness), 1, 0, 1, 1, 1);
        vm.expectRevert(DisputeCourt.ZeroAddress.selector);
        new DisputeCourt(address(tlj), address(0), 1, 0, 1, 1, 1);
        vm.expectRevert(DisputeCourt.InvalidConfig.selector);
        new DisputeCourt(address(tlj), address(randomness), 0, 0, 1, 1, 1);
        vm.expectRevert(DisputeCourt.InvalidConfig.selector);
        new DisputeCourt(address(tlj), address(randomness), 1, 0, 0, 1, 1);
    }

    function test_SetFactory_OnceByDeployer() public {
        DisputeCourt fresh = new DisputeCourt(address(tlj), address(randomness), 1, 0, 1, 1, 1);
        vm.expectRevert(DisputeCourt.OnlyEscrow.selector);
        fresh.createDispute(client, freelancer, 0);
        vm.prank(stranger);
        vm.expectRevert(DisputeCourt.OnlyDeployer.selector);
        fresh.setFactory(address(factory));
        vm.expectRevert(DisputeCourt.ZeroAddress.selector);
        fresh.setFactory(address(0));
        fresh.setFactory(address(factory));
        vm.expectRevert(DisputeCourt.FactoryAlreadySet.selector);
        fresh.setFactory(address(factory));
    }

    // --------------------------------------------------------------- staking

    function test_StakeAndUnstake() public {
        _addJurors(3);
        assertEq(court.poolSize(), 3);
        _stake(jurors[0], STAKE);
        assertEq(court.poolSize(), 3);
        assertEq(court.getJuror(jurors[0]).staked, 2 * STAKE);

        // Leaving from the middle of the pool keeps every index correct.
        vm.startPrank(jurors[0]);
        court.unstake(STAKE);
        assertEq(court.poolSize(), 3);
        court.unstake(STAKE);
        vm.stopPrank();
        assertEq(court.poolSize(), 2);
        assertEq(court.getJuror(jurors[2]).poolIndex, 1);
        assertEq(tlj.balanceOf(jurors[0]), 2 * STAKE);
        vm.prank(jurors[2]);
        court.unstake(STAKE);
        assertEq(court.poolSize(), 1);
    }

    function test_Stake_Reverts() public {
        vm.startPrank(stranger);
        vm.expectRevert(DisputeCourt.StakeTooLow.selector);
        court.stake(0);
        vm.expectRevert(DisputeCourt.StakeTooLow.selector);
        court.stake(STAKE - 1);
        vm.expectRevert(DisputeCourt.NothingToWithdraw.selector);
        court.unstake(0);
        vm.expectRevert(DisputeCourt.StakeLocked.selector);
        court.unstake(1);
        vm.stopPrank();
    }

    function test_Unstake_BlockedWhileDrawPendingOrStakeLocked() public {
        _addJurors(3);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        vm.prank(jurors[0]);
        vm.expectRevert(DisputeCourt.DrawPending.selector);
        court.unstake(STAKE);
        _draw(id);
        vm.prank(jurors[0]);
        vm.expectRevert(DisputeCourt.StakeLocked.selector);
        court.unstake(1);
    }

    // --------------------------------------------------------------- drawing

    function test_Draw_ExcludesBothParties() public {
        _stake(client, STAKE);
        _stake(freelancer, STAKE);
        _addJurors(3);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        address[] memory drawn = _draw(id);
        assertEq(drawn.length, 3);
        for (uint256 i; i < 3; ++i) {
            assertTrue(drawn[i] != client && drawn[i] != freelancer);
            assertTrue(court.getBallot(id, drawn[i]).drawn);
            assertEq(court.getJuror(drawn[i]).locked, STAKE);
        }
    }

    function test_Draw_IgnoresJurorsWhoStakedAfterTheRequest() public {
        _addJurors(3);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        address late = makeAddr("late");
        _stake(late, STAKE);
        address[] memory drawn = _draw(id);
        for (uint256 i; i < 3; ++i) {
            assertTrue(drawn[i] != late);
        }
    }

    function test_Draw_SkipsBusyJurors() public {
        _addJurors(3);
        uint256 first = _dispute(_submittedJob(1, 1 ether), 0);
        _draw(first);
        uint256 second = _dispute(_submittedJob(1, 1 ether), 0);
        assertEq(_draw(second).length, 0);
        assertEq(uint8(court.getDispute(second).phase), uint8(DisputeCourt.Phase.Drawing));
        assertEq(court.pendingDraws(), 0);

        // More jurors join, so the draw can be repeated.
        _addJurors(3);
        court.retryDraw(second);
        assertEq(_draw(second).length, 3);
    }

    /// @dev The draw runs inside the VRF callback, which gets 1,000,000 gas in the deploy script. Here almost
    ///      everyone in a large pool is busy, so every attempt is used and each storage slot is cold.
    function test_Draw_WorstCaseFitsTheCallbackGasLimit() public {
        _addJurors(60);
        for (uint256 i; i < 19; ++i) {
            uint256 id = _dispute(_submittedJob(1, 1), 0);
            randomness.fulfillWith(court.getDispute(id).requestId, i);
        }
        uint256 worst;
        for (uint256 word; word < 20; ++word) {
            uint256 snapshot = vm.snapshotState();
            uint256 id = _dispute(_submittedJob(1, 1), 0);
            uint256 requestId = court.getDispute(id).requestId;
            vm.cool(address(court));
            vm.prank(address(randomness));
            uint256 before = gasleft();
            court.fulfillRandomness(requestId, uint256(keccak256(abi.encode(word))));
            uint256 used = before - gasleft();
            if (used > worst) worst = used;
            vm.revertToState(snapshot);
        }
        emit log_named_uint("worst draw gas", worst);
        assertLt(worst, 1_000_000);
    }

    function test_RetryDraw_Reverts() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        vm.expectRevert(DisputeCourt.NotEnoughJurors.selector);
        court.retryDraw(id);
        _addJurors(3);
        court.retryDraw(id);
        vm.expectRevert(DisputeCourt.DrawPending.selector);
        court.retryDraw(id);
        _draw(id);
        vm.expectRevert(DisputeCourt.WrongPhase.selector);
        court.retryDraw(id);
    }

    function test_Dispute_OpensEvenWhenTheProviderFails() public {
        _addJurors(3);
        Escrow escrow = _submittedJob(1, 1 ether);
        vm.mockCallRevert(
            address(randomness), abi.encodeCall(IRandomnessProvider.requestRandomness, ()), "no funds"
        );
        uint256 id = _dispute(escrow, 0);
        assertEq(court.getDispute(id).requestId, 0);
        vm.clearMockedCalls();
        court.retryDraw(id);
        assertEq(_draw(id).length, 3);
    }

    function test_FulfillRandomness_OnlyProvider() public {
        vm.expectRevert(DisputeCourt.OnlyRandomness.selector);
        court.fulfillRandomness(1, 1);
        vm.prank(address(randomness));
        court.fulfillRandomness(999, 1); // unknown requests are ignored
    }

    function test_CreateDispute_OnlyGenuineEscrow() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(DisputeCourt.OnlyEscrow.selector);
        court.createDispute{ value: ARB_FEE }(client, freelancer, 0);
    }

    // ---------------------------------------------------------------- voting

    function test_Majority_ForClient() public {
        (Escrow escrow, uint256 id, address[] memory drawn) = _openedDispute();
        _vote(id, drawn, FOR_CLIENT, FOR_CLIENT, FOR_FREELANCER);
        _assertRuling(id, Ruling.ClientWins);
        assertEq(escrow.credits(client), 1 ether);

        // Majority shares the fee; the minority juror keeps the stake but earns nothing.
        assertEq(court.ethCredits(drawn[0]), ARB_FEE / 2);
        assertEq(court.ethCredits(drawn[1]), ARB_FEE / 2);
        assertEq(court.ethCredits(drawn[2]), 0);
        assertEq(court.getJuror(drawn[2]).staked, STAKE);
        assertEq(court.getJuror(drawn[2]).locked, 0);

        vm.prank(drawn[0]);
        court.withdrawEth(drawn[0]);
        assertEq(drawn[0].balance, ARB_FEE / 2);
    }

    function test_Majority_ForFreelancer_ReturnsFeeDustToClient() public {
        (Escrow escrow, uint256 id, address[] memory drawn) = _openedDispute();
        _vote(id, drawn, FOR_FREELANCER, FOR_FREELANCER, FOR_FREELANCER);
        _assertRuling(id, Ruling.FreelancerWins);
        assertEq(escrow.credits(freelancer), 0.99 ether);
        assertEq(court.ethCredits(client), ARB_FEE - (ARB_FEE / 3) * 3);
    }

    function test_NonRevealer_IsSlashedAndMajorityPaid() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        for (uint256 i; i < 3; ++i) {
            _commit(id, drawn[i], FOR_CLIENT);
        }
        _reveal(id, drawn[0], FOR_CLIENT);
        _reveal(id, drawn[1], FOR_CLIENT);
        vm.expectRevert(DisputeCourt.NotReady.selector);
        court.finalize(id);
        skip(REVEAL);
        court.finalize(id);

        _assertRuling(id, Ruling.ClientWins);
        assertEq(court.getJuror(drawn[2]).staked, 0);
        assertEq(court.getJuror(drawn[2]).poolIndex, 0);
        assertEq(court.getJuror(drawn[0]).staked, STAKE + STAKE / 2);
        assertEq(court.poolSize(), 4);
    }

    function test_Tie_SplitsAndPaysBothRevealers() public {
        (Escrow escrow, uint256 id, address[] memory drawn) = _openedDispute();
        _commit(id, drawn[0], FOR_CLIENT);
        _commit(id, drawn[1], FOR_FREELANCER);
        skip(COMMIT);
        _reveal(id, drawn[0], FOR_CLIENT);
        _reveal(id, drawn[1], FOR_FREELANCER);
        court.finalize(id); // everyone who committed has revealed
        _assertRuling(id, Ruling.Split);
        assertEq(escrow.credits(client), 0.5 ether);
        assertEq(escrow.credits(freelancer), 0.495 ether);
        assertEq(court.ethCredits(drawn[0]), ARB_FEE / 2);
        assertEq(court.getJuror(drawn[2]).staked, 0);
    }

    function test_TooFewReveals_Splits() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        _commit(id, drawn[0], FOR_CLIENT);
        skip(COMMIT);
        _reveal(id, drawn[0], FOR_CLIENT);
        court.finalize(id);
        _assertRuling(id, Ruling.Split);
        assertEq(court.ethCredits(drawn[0]), ARB_FEE);
        assertEq(court.getJuror(drawn[0]).staked, 3 * STAKE);
    }

    function test_NobodyVotes_SplitsAndRefundsFee() public {
        (Escrow escrow, uint256 id,) = _openedDispute();
        vm.expectRevert(DisputeCourt.NotReady.selector);
        court.finalize(id);
        skip(COMMIT);
        court.finalize(id);
        _assertRuling(id, Ruling.Split);
        assertEq(court.ethCredits(client), ARB_FEE);
        assertEq(court.carryOver(), 3 * STAKE);
        assertTrue(escrow.closed());

        // The slashed stake is paid out in the next dispute that has a winner.
        _addJurors(3);
        uint256 next = _dispute(_submittedJob(1, 1 ether), 0);
        address[] memory drawn = _draw(next);
        _vote(next, drawn, FOR_CLIENT, FOR_CLIENT, FOR_CLIENT);
        assertEq(court.carryOver(), 0);
        assertEq(court.getJuror(drawn[0]).staked, 2 * STAKE);
    }

    function test_DrawTimeout_SplitsAndRefundsFee() public {
        _addJurors(3);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        uint256 requestId = court.getDispute(id).requestId;
        skip(DRAW_TIMEOUT - 1);
        assertFalse(court.isFinalizable(id));
        skip(1);
        assertTrue(court.isFinalizable(id));
        court.finalize(id);
        _assertRuling(id, Ruling.Split);
        assertEq(court.ethCredits(client), ARB_FEE);
        assertEq(court.pendingDraws(), 0);

        // A late answer changes nothing.
        randomness.fulfill(requestId);
        assertEq(court.getDispute(id).jurors.length, 0);
        vm.expectRevert(DisputeCourt.NotReady.selector);
        court.finalize(id);
    }

    function test_DrawTimeout_WorksWithNoJurorsAtAll() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        skip(DRAW_TIMEOUT);
        court.finalize(id);
        assertEq(escrow.credits(client), 0.5 ether);
        assertEq(court.ethCredits(client), ARB_FEE);
    }

    function test_SlashDuringPendingDraw_KeepsPoolOrderUntilLater() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        _addJurors(3);
        uint256 second = _dispute(_submittedJob(1, 1 ether), 0);
        skip(COMMIT);
        court.finalize(id);
        assertEq(court.getJuror(drawn[0]).staked, 0);
        assertGt(court.getJuror(drawn[0]).poolIndex, 0);
        assertEq(court.poolSize(), 8);

        // Slashed jurors are still listed, but cannot be drawn.
        address[] memory next = _draw(second);
        assertEq(next.length, 3);
        for (uint256 i; i < next.length; ++i) {
            assertEq(court.getJuror(next[i]).locked, STAKE);
            assertTrue(next[i] != drawn[0] && next[i] != drawn[1] && next[i] != drawn[2]);
        }
    }

    function test_Commit_Reverts() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        vm.prank(stranger);
        vm.expectRevert(DisputeCourt.NotJuror.selector);
        court.commitVote(id, HASH);
        vm.startPrank(drawn[0]);
        vm.expectRevert(DisputeCourt.EmptyCommitment.selector);
        court.commitVote(id, 0);
        court.commitVote(id, HASH);
        vm.expectRevert(DisputeCourt.AlreadyCommitted.selector);
        court.commitVote(id, HASH);
        vm.stopPrank();
        skip(COMMIT);
        vm.prank(drawn[1]);
        vm.expectRevert(DisputeCourt.WrongPhase.selector);
        court.commitVote(id, HASH);
    }

    function test_Reveal_Reverts() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        _commit(id, drawn[0], FOR_CLIENT);
        _commit(id, drawn[1], FOR_CLIENT);
        vm.startPrank(drawn[0]);
        vm.expectRevert(DisputeCourt.WrongPhase.selector);
        court.revealVote(id, FOR_CLIENT, SALT);
        skip(COMMIT);
        vm.expectRevert(DisputeCourt.InvalidVote.selector);
        court.revealVote(id, NONE, SALT);
        vm.expectRevert(DisputeCourt.CommitmentMismatch.selector);
        court.revealVote(id, FOR_FREELANCER, SALT);
        vm.expectRevert(DisputeCourt.CommitmentMismatch.selector);
        court.revealVote(id, FOR_CLIENT, HASH);
        court.revealVote(id, FOR_CLIENT, SALT);
        vm.expectRevert(DisputeCourt.AlreadyRevealed.selector);
        court.revealVote(id, FOR_CLIENT, SALT);
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(DisputeCourt.NotJuror.selector);
        court.revealVote(id, FOR_CLIENT, SALT);
        skip(REVEAL);
        vm.prank(drawn[1]);
        vm.expectRevert(DisputeCourt.WrongPhase.selector);
        court.revealVote(id, FOR_CLIENT, SALT);
    }

    function test_AllCommitted_OpensRevealEarly() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        for (uint256 i; i < 3; ++i) {
            _commit(id, drawn[i], FOR_CLIENT);
        }
        assertEq(court.getDispute(id).commitEndsAt, block.timestamp);
        _reveal(id, drawn[0], FOR_CLIENT);
    }

    function test_WithdrawEth_Reverts() public {
        vm.startPrank(stranger);
        vm.expectRevert(DisputeCourt.NothingToWithdraw.selector);
        court.withdrawEth(stranger);
        vm.expectRevert(DisputeCourt.InvalidRecipient.selector);
        court.withdrawEth(address(0));
        vm.stopPrank();
    }
}
