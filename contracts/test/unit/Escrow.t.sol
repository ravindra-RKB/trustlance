// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { Ruling } from "../../src/interfaces/IDisputeCourt.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import { Base } from "../utils/Base.t.sol";

contract EscrowTest is Base {
    function _wrongState(IEscrow.MilestoneState state) private pure returns (bytes memory) {
        return abi.encodeWithSelector(Escrow.WrongState.selector, state);
    }

    // ---------------------------------------------------------------- hiring

    function _openJob() private returns (Escrow) {
        EscrowFactory.JobParams memory p = _params(1, 1 ether);
        p.freelancer = address(0);
        vm.prank(client);
        return Escrow(factory.createJob{ value: 1 ether }(p));
    }

    function test_OpenJob_ApplyInviteAccept() public {
        Escrow escrow = _openJob();
        vm.expectEmit(address(escrow));
        emit Escrow.Applied(freelancer, "I can do this");
        vm.prank(freelancer);
        escrow.applyForJob("I can do this");
        assertTrue(escrow.hasApplied(freelancer));

        vm.prank(client);
        escrow.inviteFreelancer(freelancer);
        vm.prank(freelancer);
        escrow.acceptJob();
        assertTrue(escrow.accepted());
    }

    function test_Apply_Reverts() public {
        Escrow escrow = _openJob();
        vm.prank(client);
        vm.expectRevert(Escrow.InvalidFreelancer.selector);
        escrow.applyForJob("me");

        vm.startPrank(freelancer);
        vm.expectRevert(Escrow.TextTooLong.selector);
        escrow.applyForJob(string(new bytes(1001)));
        escrow.applyForJob("me");
        vm.expectRevert(Escrow.AlreadyApplied.selector);
        escrow.applyForJob("me again");
        vm.stopPrank();

        vm.prank(client);
        escrow.inviteFreelancer(freelancer);
        vm.prank(stranger);
        vm.expectRevert(Escrow.NotOpenToApplications.selector);
        escrow.applyForJob("late");

        Escrow cancelled = _openJob();
        vm.prank(client);
        cancelled.cancelUnaccepted();
        vm.prank(stranger);
        vm.expectRevert(Escrow.AlreadyClosed.selector);
        cancelled.applyForJob("late");
    }

    function test_Invite_Reverts() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.inviteFreelancer(stranger);
        vm.startPrank(client);
        vm.expectRevert(Escrow.InvalidFreelancer.selector);
        escrow.inviteFreelancer(client);
        vm.stopPrank();
        vm.prank(freelancer);
        escrow.acceptJob();
        vm.prank(client);
        vm.expectRevert(Escrow.AlreadyAccepted.selector);
        escrow.inviteFreelancer(stranger);
    }

    function test_Invite_CanBeWithdrawn() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.prank(client);
        escrow.inviteFreelancer(address(0));
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.acceptJob();
    }

    function test_Accept_Reverts() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.acceptJob();

        uint256 snapshot = vm.snapshotState();
        skip(7 days + 1);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.DeadlinePassed.selector);
        escrow.acceptJob();
        vm.revertToState(snapshot);

        vm.startPrank(freelancer);
        escrow.acceptJob();
        vm.expectRevert(Escrow.AlreadyAccepted.selector);
        escrow.acceptJob();
        vm.stopPrank();
    }

    function test_CancelUnaccepted_RefundsInFullWithoutFee() public {
        Escrow escrow = _createEthJob(3, 1 ether);
        vm.startPrank(client);
        escrow.cancelUnaccepted();
        assertEq(escrow.credits(client), 3 ether);
        assertTrue(escrow.closed());
        assertFalse(escrow.completed());
        _assertState(escrow, 2, IEscrow.MilestoneState.Refunded);

        vm.expectRevert(Escrow.AlreadyClosed.selector);
        escrow.cancelUnaccepted();
        vm.expectRevert(Escrow.AlreadyClosed.selector);
        escrow.inviteFreelancer(stranger);
        vm.stopPrank();
        vm.prank(freelancer);
        vm.expectRevert(Escrow.AlreadyClosed.selector);
        escrow.acceptJob();
    }

    function test_CancelUnaccepted_RevertsAfterAcceptance() public {
        Escrow escrow = _activeJob(1, 1 ether);
        vm.prank(client);
        vm.expectRevert(Escrow.AlreadyAccepted.selector);
        escrow.cancelUnaccepted();
    }

    // ------------------------------------------------------- submit and approve

    function test_HappyPath_PaysFreelancerAndFee() public {
        Escrow escrow = _activeJob(2, 1 ether);
        for (uint256 i; i < 2; ++i) {
            _submit(escrow, i);
            _assertState(escrow, i, IEscrow.MilestoneState.Submitted);
            vm.prank(client);
            escrow.approve(i);
            _assertState(escrow, i, IEscrow.MilestoneState.Approved);
        }
        assertTrue(escrow.closed());
        assertTrue(escrow.completed());

        vm.prank(freelancer);
        escrow.withdraw(freelancer);
        vm.prank(treasury);
        escrow.withdraw(treasury);
        assertEq(freelancer.balance, 1 ether + 1.98 ether);
        assertEq(treasury.balance, 0.02 ether);
        assertEq(address(escrow).balance, 0);
    }

    function test_HappyPath_WithTokens() public {
        Escrow escrow = _createTokenJob(1, 1000e6);
        vm.prank(freelancer);
        escrow.acceptJob();
        _submit(escrow, 0);
        vm.prank(client);
        escrow.approve(0);
        vm.prank(freelancer);
        escrow.withdraw(stranger);
        assertEq(usdc.balanceOf(stranger), 990e6);
        assertEq(usdc.balanceOf(address(escrow)), 10e6);
    }

    function test_Submit_StoresHashAndEmitsLink() public {
        Escrow escrow = _activeJob(1, 1 ether);
        vm.expectEmit(address(escrow));
        emit Escrow.WorkSubmitted(0, "https://example.com/work", HASH, uint64(block.timestamp + REVIEW));
        _submit(escrow, 0);
        IEscrow.Milestone memory m = escrow.getMilestones()[0];
        assertEq(m.contentHash, HASH);
        assertEq(m.submittedAt, block.timestamp);
    }

    function test_Submit_Reverts() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.startPrank(freelancer);
        vm.expectRevert(Escrow.NotAccepted.selector);
        escrow.submitWork(0, "x", HASH);
        escrow.acceptJob();
        vm.expectRevert(Escrow.InvalidMilestone.selector);
        escrow.submitWork(1, "x", HASH);
        vm.expectRevert(Escrow.EmptyWork.selector);
        escrow.submitWork(0, "", HASH);
        vm.expectRevert(Escrow.EmptyWork.selector);
        escrow.submitWork(0, "x", bytes32(0));
        vm.expectRevert(Escrow.TextTooLong.selector);
        escrow.submitWork(0, string(new bytes(1001)), HASH);
        vm.stopPrank();
        vm.prank(client);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.submitWork(0, "x", HASH);

        skip(7 days + 1);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.DeadlinePassed.selector);
        escrow.submitWork(0, "x", HASH);
    }

    function test_Submit_AllowedExactlyAtDeadline() public {
        Escrow escrow = _activeJob(1, 1 ether);
        skip(7 days);
        vm.prank(client);
        vm.expectRevert(Escrow.DeadlineNotPassed.selector);
        escrow.refundExpired(0);
        _submit(escrow, 0);
    }

    function test_Approve_Reverts() public {
        Escrow escrow = _activeJob(1, 1 ether);
        vm.prank(client);
        vm.expectRevert(_wrongState(IEscrow.MilestoneState.Funded));
        escrow.approve(0);
        _submit(escrow, 0);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.approve(0);
        vm.startPrank(client);
        escrow.approve(0);
        vm.expectRevert(_wrongState(IEscrow.MilestoneState.Approved));
        escrow.approve(0);
        vm.stopPrank();
    }

    function test_ClaimAfterReview_WhenClientIsSilent() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        skip(REVIEW);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.ReviewPeriodActive.selector);
        escrow.claimAfterReview(0);

        skip(1);
        vm.prank(client);
        vm.expectRevert(Escrow.ReviewPeriodOver.selector);
        escrow.openDispute{ value: ARB_FEE }(0, "too late");
        vm.prank(stranger);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.claimAfterReview(0);

        vm.expectEmit(address(escrow));
        emit Escrow.MilestoneApproved(0, true);
        vm.prank(freelancer);
        escrow.claimAfterReview(0);
        assertEq(escrow.credits(freelancer), 0.99 ether);
    }

    // -------------------------------------------------------------- deadlines

    function test_RefundExpired_ReturnsMilestoneAndKeepsOthers() public {
        Escrow escrow = _activeJob(2, 1 ether);
        skip(7 days + 1);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.refundExpired(0);
        vm.prank(client);
        escrow.refundExpired(0);
        assertEq(escrow.credits(client), 1 ether);
        assertEq(escrow.lockedAmount(), 1 ether);
        assertFalse(escrow.closed());

        // The second milestone can still be delivered, and the job then counts as completed.
        _submit(escrow, 1);
        vm.prank(client);
        escrow.approve(1);
        assertTrue(escrow.completed());
    }

    function test_RefundExpired_AllMilestonesDoesNotCountAsCompleted() public {
        Escrow escrow = _activeJob(1, 1 ether);
        skip(7 days + 1);
        vm.prank(client);
        escrow.refundExpired(0);
        assertTrue(escrow.closed());
        assertFalse(escrow.completed());
        assertEq(reputation.getProfile(freelancer).jobsAsFreelancer, 0);
    }

    function test_RefundExpired_RevertsBeforeAcceptance() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        skip(8 days);
        vm.prank(client);
        vm.expectRevert(Escrow.NotAccepted.selector);
        escrow.refundExpired(0);
    }

    function test_ExtendDeadline() public {
        Escrow escrow = _activeJob(1, 1 ether);
        uint64 deadline = escrow.getMilestones()[0].deadline;
        vm.startPrank(client);
        vm.expectRevert(Escrow.InvalidDeadline.selector);
        escrow.extendDeadline(0, deadline);
        skip(10 days);
        vm.expectRevert(Escrow.InvalidDeadline.selector);
        escrow.extendDeadline(0, deadline + 1);
        escrow.extendDeadline(0, deadline + 10 days);
        vm.stopPrank();
        _submit(escrow, 0);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.extendDeadline(0, deadline + 20 days);
    }

    // --------------------------------------------------------------- disputes

    function test_OpenDispute_LocksMilestone() public {
        _addJurors(5);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        _assertState(escrow, 0, IEscrow.MilestoneState.Disputed);
        assertEq(escrow.getMilestones()[0].disputeId, id);
        assertEq(address(escrow).balance, 1 ether);
        assertEq(address(court).balance, ARB_FEE);

        vm.prank(client);
        vm.expectRevert(_wrongState(IEscrow.MilestoneState.Disputed));
        escrow.approve(0);
        skip(30 days);
        vm.prank(freelancer);
        vm.expectRevert(_wrongState(IEscrow.MilestoneState.Disputed));
        escrow.claimAfterReview(0);
    }

    function test_OpenDispute_Reverts() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        vm.deal(freelancer, 1 ether);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.openDispute{ value: ARB_FEE }(0, "x");
        vm.startPrank(client);
        vm.expectRevert(DisputeCourt.WrongArbitrationFee.selector);
        escrow.openDispute{ value: ARB_FEE - 1 }(0, "x");
        vm.expectRevert(Escrow.TextTooLong.selector);
        escrow.openDispute{ value: ARB_FEE }(0, string(new bytes(1001)));
        vm.stopPrank();
    }

    function test_Evidence_OnlyFromPartiesDuringDispute() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        vm.prank(freelancer);
        vm.expectRevert(_wrongState(IEscrow.MilestoneState.Submitted));
        escrow.submitEvidence(0, "early");
        _dispute(escrow, 0);
        vm.prank(stranger);
        vm.expectRevert(Escrow.OnlyParty.selector);
        escrow.submitEvidence(0, "spam");
        vm.expectEmit(address(escrow));
        emit Escrow.EvidenceSubmitted(0, freelancer, "I delivered the agreed scope");
        vm.prank(freelancer);
        escrow.submitEvidence(0, "I delivered the agreed scope");
    }

    function test_Rule_OnlyCourt() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        _dispute(escrow, 0);
        vm.prank(owner);
        vm.expectRevert(Escrow.OnlyCourt.selector);
        escrow.rule(0, Ruling.ClientWins);
    }

    function test_Rule_PaysByResult() public {
        Ruling[3] memory rulings = [Ruling.ClientWins, Ruling.FreelancerWins, Ruling.Split];
        uint256[3] memory toClient = [uint256(1 ether), 0, 0.5 ether];
        uint256[3] memory toFreelancer = [uint256(0), 0.99 ether, 0.495 ether];
        for (uint256 i; i < 3; ++i) {
            Escrow escrow = _submittedJob(1, 1 ether);
            _dispute(escrow, 0);
            vm.prank(address(court));
            escrow.rule(0, rulings[i]);
            assertEq(escrow.credits(client), toClient[i]);
            assertEq(escrow.credits(freelancer), toFreelancer[i]);
            _assertState(escrow, 0, IEscrow.MilestoneState.Resolved);
            assertTrue(escrow.completed());
        }
    }

    // ------------------------------------------------------------- settlement

    function _propose(Escrow escrow, address from, uint16 bps) private returns (uint64 nonce) {
        vm.prank(from);
        escrow.proposeSettlement(bps);
        (Escrow.Settlement memory offer, bool valid) = escrow.getSettlement();
        assertTrue(valid);
        return offer.nonce;
    }

    function test_Settlement_CancelRefundsEverything() public {
        Escrow escrow = _submittedJob(3, 1 ether);
        uint64 nonce = _propose(escrow, freelancer, 0);
        vm.prank(client);
        escrow.acceptSettlement(nonce, 0);
        assertEq(escrow.credits(client), 3 ether);
        assertTrue(escrow.closed());
        assertFalse(escrow.completed());
        _assertState(escrow, 0, IEscrow.MilestoneState.Refunded);
    }

    function test_Settlement_SplitPaysBoth() public {
        Escrow escrow = _submittedJob(2, 1 ether);
        uint64 nonce = _propose(escrow, client, 3000);
        vm.prank(freelancer);
        escrow.acceptSettlement(nonce, 3000);
        assertEq(escrow.credits(client), 1.4 ether);
        assertEq(escrow.credits(freelancer), 0.594 ether);
        assertEq(escrow.credits(treasury), 0.006 ether);
        _assertState(escrow, 1, IEscrow.MilestoneState.Resolved);
        assertTrue(escrow.completed());
    }

    function test_Settlement_LeavesDisputedAndPaidMilestonesAlone() public {
        Escrow escrow = _submittedJob(3, 1 ether);
        vm.prank(client);
        escrow.approve(0);
        _submit(escrow, 1);
        _dispute(escrow, 1);
        uint64 nonce = _propose(escrow, client, 0);
        vm.prank(freelancer);
        escrow.acceptSettlement(nonce, 0);
        _assertState(escrow, 0, IEscrow.MilestoneState.Approved);
        _assertState(escrow, 1, IEscrow.MilestoneState.Disputed);
        _assertState(escrow, 2, IEscrow.MilestoneState.Refunded);
        assertEq(escrow.lockedAmount(), 1 ether);
        assertFalse(escrow.closed());

        nonce = _propose(escrow, client, 0);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.NothingToSettle.selector);
        escrow.acceptSettlement(nonce, 0);
    }

    function test_Settlement_GoesStaleWhenAMilestoneChanges() public {
        Escrow escrow = _activeJob(2, 1 ether);
        uint64 nonce = _propose(escrow, client, 0);
        _submit(escrow, 0);
        (, bool valid) = escrow.getSettlement();
        assertFalse(valid);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.StaleSettlement.selector);
        escrow.acceptSettlement(nonce, 0);
    }

    function test_Settlement_ProposerCannotSwapTerms() public {
        Escrow escrow = _activeJob(1, 1 ether);
        uint64 nonce = _propose(escrow, client, 9000);
        _propose(escrow, client, 0);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.StaleSettlement.selector);
        escrow.acceptSettlement(nonce, 9000);
    }

    function test_Settlement_Reverts() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.prank(client);
        vm.expectRevert(Escrow.NotAccepted.selector);
        escrow.proposeSettlement(0);
        vm.prank(freelancer);
        escrow.acceptJob();
        vm.prank(stranger);
        vm.expectRevert(Escrow.OnlyParty.selector);
        escrow.proposeSettlement(0);
        vm.prank(client);
        vm.expectRevert(Escrow.InvalidBps.selector);
        escrow.proposeSettlement(10_001);
        vm.prank(client);
        vm.expectRevert(Escrow.StaleSettlement.selector);
        escrow.acceptSettlement(0, 0);

        uint64 nonce = _propose(escrow, client, 5000);
        vm.prank(client);
        vm.expectRevert(Escrow.OwnSettlement.selector);
        escrow.acceptSettlement(nonce, 5000);
        vm.prank(freelancer);
        vm.expectRevert(Escrow.OnlyParty.selector);
        escrow.withdrawSettlement();
        vm.prank(client);
        escrow.withdrawSettlement();
        vm.prank(freelancer);
        vm.expectRevert(Escrow.StaleSettlement.selector);
        escrow.acceptSettlement(nonce, 5000);

        _submit(escrow, 0);
        vm.startPrank(client);
        escrow.approve(0);
        vm.expectRevert(Escrow.AlreadyClosed.selector);
        escrow.proposeSettlement(0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------- withdrawal

    function test_Withdraw_Reverts() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        vm.startPrank(freelancer);
        vm.expectRevert(Escrow.NothingToWithdraw.selector);
        escrow.withdraw(freelancer);
        vm.expectRevert(Escrow.InvalidRecipient.selector);
        escrow.withdraw(address(0));
        vm.expectRevert(Escrow.InvalidRecipient.selector);
        escrow.withdraw(address(escrow));
        vm.stopPrank();
    }

    function test_DirectEthTransfer_IsRejected() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(escrow).call{ value: 1 }("");
        assertFalse(ok);
    }
}
