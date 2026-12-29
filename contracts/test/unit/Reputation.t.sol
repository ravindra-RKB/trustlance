// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Escrow } from "../../src/Escrow.sol";
import { Reputation } from "../../src/Reputation.sol";
import { Base } from "../utils/Base.t.sol";

contract ReputationTest is Base {
    Escrow internal escrow;

    function _completeJob() private {
        escrow = _submittedJob(1, 1 ether);
        vm.prank(client);
        escrow.approve(0);
    }

    function test_CompletedJob_IsRecordedForBothSides() public {
        _completeJob();
        assertEq(reputation.getProfile(client).jobsAsClient, 1);
        assertEq(reputation.getProfile(client).jobsAsFreelancer, 0);
        assertEq(reputation.getProfile(freelancer).jobsAsFreelancer, 1);
        assertEq(reputation.getCompletedJob(address(escrow)).client, client);
    }

    function test_BothPartiesRateOnce() public {
        _completeJob();
        vm.expectEmit(address(reputation));
        emit Reputation.Rated(address(escrow), client, freelancer, 5, "Great work");
        vm.prank(client);
        reputation.rate(address(escrow), 5, "Great work");
        vm.prank(freelancer);
        reputation.rate(address(escrow), 4, "");

        assertEq(reputation.getProfile(freelancer).ratingSum, 5);
        assertEq(reputation.getProfile(freelancer).ratingCount, 1);
        assertEq(reputation.getProfile(client).ratingSum, 4);

        vm.prank(client);
        vm.expectRevert(Reputation.AlreadyRated.selector);
        reputation.rate(address(escrow), 1, "");
        vm.prank(freelancer);
        vm.expectRevert(Reputation.AlreadyRated.selector);
        reputation.rate(address(escrow), 1, "");
    }

    function test_Rate_RejectsStrangersAndUnfinishedJobs() public {
        _completeJob();
        vm.prank(stranger);
        vm.expectRevert(Reputation.NotJobParty.selector);
        reputation.rate(address(escrow), 5, "");

        Escrow unfinished = _submittedJob(1, 1 ether);
        vm.prank(client);
        vm.expectRevert(Reputation.JobNotCompleted.selector);
        reputation.rate(address(unfinished), 5, "");
    }

    function test_Rate_RejectsCancelledJobs() public {
        escrow = _createEthJob(1, 1 ether);
        vm.startPrank(client);
        escrow.cancelUnaccepted();
        vm.expectRevert(Reputation.JobNotCompleted.selector);
        reputation.rate(address(escrow), 5, "");
        vm.stopPrank();
        assertEq(reputation.getProfile(client).jobsAsClient, 0);
    }

    function test_Rate_RejectsBadInput() public {
        _completeJob();
        vm.startPrank(client);
        vm.expectRevert(Reputation.InvalidStars.selector);
        reputation.rate(address(escrow), 0, "");
        vm.expectRevert(Reputation.InvalidStars.selector);
        reputation.rate(address(escrow), 6, "");
        vm.expectRevert(Reputation.CommentTooLong.selector);
        reputation.rate(address(escrow), 5, string(new bytes(501)));
        vm.stopPrank();
    }

    function test_RecordCompletion_OnlyByGenuineEscrowAndOnce() public {
        vm.prank(stranger);
        vm.expectRevert(Reputation.OnlyEscrow.selector);
        reputation.recordCompletion(client, freelancer);

        _completeJob();
        vm.prank(address(escrow));
        vm.expectRevert(Reputation.AlreadyRecorded.selector);
        reputation.recordCompletion(client, freelancer);
    }
}
