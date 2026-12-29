// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { Ruling } from "../../src/interfaces/IDisputeCourt.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import {
    FalseReturningToken,
    FeeOnTransferToken,
    HookToken,
    NoReturnToken,
    ReentrantFreelancer,
    ReentrantJuror,
    RejectsEth
} from "../utils/Attackers.sol";
import { Base } from "../utils/Base.t.sol";

contract AttacksTest is Base {
    // ------------------------------------------------------------ reentrancy

    /// @dev One-ether job whose freelancer is `attacker`, already approved by the client.
    function _paidJobFor(address attacker) private returns (Escrow escrow) {
        EscrowFactory.JobParams memory p = _params(2, 1 ether);
        p.freelancer = attacker;
        vm.prank(client);
        escrow = Escrow(factory.createJob{ value: 2 ether }(p));
        vm.startPrank(attacker);
        escrow.acceptJob();
        escrow.submitWork(0, "x", HASH);
        vm.stopPrank();
        vm.prank(client);
        escrow.approve(0);
    }

    function test_ReentrantReceiver_IsPaidOnlyOnce() public {
        ReentrantFreelancer attacker = new ReentrantFreelancer();
        Escrow escrow = _paidJobFor(address(attacker));
        attacker.setUp(escrow, abi.encodeCall(Escrow.withdraw, (address(attacker))), true);
        attacker.run(address(escrow), abi.encodeCall(Escrow.withdraw, (address(attacker))));

        assertTrue(attacker.reentryBlocked());
        assertEq(attacker.received(), 0.99 ether);
        assertEq(address(escrow).balance, 1.01 ether);
        assertEq(escrow.credits(address(attacker)), 0);
    }

    function test_ReentrantReceiver_RevertingRollsBackItsOwnPaymentOnly() public {
        ReentrantFreelancer attacker = new ReentrantFreelancer();
        Escrow escrow = _paidJobFor(address(attacker));
        attacker.setUp(escrow, abi.encodeCall(Escrow.withdraw, (address(attacker))), false);
        vm.expectRevert(Escrow.EthTransferFailed.selector);
        attacker.run(address(escrow), abi.encodeCall(Escrow.withdraw, (address(attacker))));
        assertEq(escrow.credits(address(attacker)), 0.99 ether);
    }

    /// @dev Tries to use the payout callback to reach a different function that also moves money.
    function test_ReentrantReceiver_CannotCrossIntoClaim() public {
        ReentrantFreelancer attacker = new ReentrantFreelancer();
        Escrow escrow = _paidJobFor(address(attacker));
        vm.prank(address(attacker));
        escrow.submitWork(1, "x", HASH);
        skip(REVIEW + 1);
        attacker.setUp(escrow, abi.encodeCall(Escrow.claimAfterReview, (1)), true);
        attacker.run(address(escrow), abi.encodeCall(Escrow.withdraw, (address(attacker))));
        assertTrue(attacker.reentryBlocked());
        _assertState(escrow, 1, IEscrow.MilestoneState.Submitted);
    }

    function test_ReentrantJuror_IsPaidOnlyOnce() public {
        ReentrantJuror attacker = new ReentrantJuror(court);
        _stake(address(attacker), STAKE);
        _addJurors(2);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        address[] memory drawn = _draw(id);
        vm.deal(address(court), address(court).balance + 5 ether);
        _vote(id, drawn, DisputeCourt.Vote.Client, DisputeCourt.Vote.Client, DisputeCourt.Vote.Client);
        attacker.run(address(court), abi.encodeCall(DisputeCourt.withdrawEth, (address(attacker))));
        assertEq(attacker.received(), ARB_FEE / 3);
    }

    // -------------------------------------------------------- hostile receiver

    function test_RejectingReceiver_CannotBlockOthersAndCanRedirect() public {
        RejectsEth bad = new RejectsEth();
        Escrow escrow = _paidJobFor(address(bad));

        vm.expectRevert(Escrow.EthTransferFailed.selector);
        bad.run(address(escrow), abi.encodeCall(Escrow.withdraw, (address(bad))));

        // Everyone else still gets paid.
        vm.prank(treasury);
        escrow.withdraw(treasury);
        skip(14 days + 1);
        vm.startPrank(client);
        escrow.refundExpired(1);
        escrow.withdraw(client);
        vm.stopPrank();

        // And the contract can still collect its own money at another address.
        bad.run(address(escrow), abi.encodeCall(Escrow.withdraw, (stranger)));
        assertEq(stranger.balance, 1 ether + 0.99 ether);
        assertEq(address(escrow).balance, 0);
    }

    function test_RejectingClient_CannotBlockAFreelancerWin() public {
        _addJurors(3);
        RejectsEth bad = new RejectsEth();
        vm.deal(address(bad), 2 ether);
        EscrowFactory.JobParams memory p = _params(1, 1 ether);
        vm.prank(address(bad));
        Escrow escrow = Escrow(factory.createJob{ value: 1 ether }(p));
        vm.prank(freelancer);
        escrow.acceptJob();
        _submit(escrow, 0);
        vm.prank(address(bad));
        uint256 id = escrow.openDispute{ value: ARB_FEE }(0, "x");
        address[] memory drawn = _draw(id);
        DisputeCourt.Vote v = DisputeCourt.Vote.Freelancer;
        _vote(id, drawn, v, v, v);
        vm.prank(freelancer);
        escrow.withdraw(freelancer);
        assertEq(freelancer.balance, 1.99 ether);
    }

    function test_RejectingJuror_CanRedirectItsFee() public {
        RejectsEth bad = new RejectsEth();
        _stake(address(bad), STAKE);
        _addJurors(2);
        uint256 id = _dispute(_submittedJob(1, 1 ether), 0);
        address[] memory drawn = _draw(id);
        DisputeCourt.Vote v = DisputeCourt.Vote.Client;
        _vote(id, drawn, v, v, v);
        vm.expectRevert(DisputeCourt.EthTransferFailed.selector);
        bad.run(address(court), abi.encodeCall(DisputeCourt.withdrawEth, (address(bad))));
        bad.run(address(court), abi.encodeCall(DisputeCourt.withdrawEth, (stranger)));
        assertEq(stranger.balance, 1 ether + ARB_FEE / 3);
    }

    // --------------------------------------------------------- hostile tokens

    function _tokenJob(address token) private returns (EscrowFactory.JobParams memory p) {
        vm.prank(owner);
        factory.setTokenAllowed(token, true);
        p = _params(1, 100e18);
        p.token = token;
    }

    function test_FeeOnTransferToken_IsRejected() public {
        FeeOnTransferToken token = new FeeOnTransferToken();
        EscrowFactory.JobParams memory p = _tokenJob(address(token));
        token.mint(client, 100e18);
        vm.startPrank(client);
        token.approve(address(factory), 100e18);
        vm.expectRevert(EscrowFactory.UnsupportedToken.selector);
        factory.createJob(p);
        vm.stopPrank();
        assertEq(token.balanceOf(client), 100e18);
    }

    function test_FalseReturningToken_IsRejected() public {
        FalseReturningToken token = new FalseReturningToken();
        EscrowFactory.JobParams memory p = _tokenJob(address(token));
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(token)));
        factory.createJob(p);
    }

    function test_NoReturnToken_Works() public {
        NoReturnToken token = new NoReturnToken();
        EscrowFactory.JobParams memory p = _tokenJob(address(token));
        token.mint(client, 100e18);
        vm.startPrank(client);
        Escrow escrow = Escrow(factory.createJob(p));
        escrow.cancelUnaccepted();
        escrow.withdraw(client);
        vm.stopPrank();
        assertEq(token.balanceOf(client), 100e18);
    }

    function test_HookToken_CannotReenterFactoryOrEscrow() public {
        HookToken token = new HookToken();
        EscrowFactory.JobParams memory p = _tokenJob(address(token));
        p.freelancer = address(token);
        token.mint(client, 200e18);
        token.setHook(address(factory), abi.encodeCall(EscrowFactory.createJob, (p)));
        vm.startPrank(client);
        token.approve(address(factory), 200e18);
        Escrow escrow = Escrow(factory.createJob(p));
        vm.stopPrank();
        assertFalse(token.hookSucceeded());
        assertEq(factory.jobCount(), 1);

        vm.startPrank(address(token));
        escrow.acceptJob();
        escrow.submitWork(0, "x", HASH);
        vm.stopPrank();
        vm.prank(client);
        escrow.approve(0);
        token.setHook(address(escrow), abi.encodeCall(Escrow.withdraw, (address(token))));
        vm.prank(address(token));
        escrow.withdraw(address(token));
        assertFalse(token.hookSucceeded());
        assertEq(token.balanceOf(address(token)), 99e18);
        assertEq(token.balanceOf(address(escrow)), 1e18);
    }

    // ----------------------------------------------------------------- voting

    function test_VoteCopying_CopiedCommitmentCannotBeRevealed() public {
        (, uint256 id, address[] memory drawn) = _openedDispute();
        bytes32 original = court.hashVote(id, drawn[0], DisputeCourt.Vote.Client, SALT);
        vm.prank(drawn[0]);
        court.commitVote(id, original);
        vm.prank(drawn[1]);
        court.commitVote(id, original);
        skip(COMMIT);

        vm.prank(drawn[0]);
        court.revealVote(id, DisputeCourt.Vote.Client, SALT);
        // The copier now knows the vote and the salt, but the commitment is bound to the first juror.
        vm.prank(drawn[1]);
        vm.expectRevert(DisputeCourt.CommitmentMismatch.selector);
        court.revealVote(id, DisputeCourt.Vote.Client, SALT);

        skip(REVEAL);
        court.finalize(id);
        assertEq(court.getJuror(drawn[1]).staked, 0);
    }

    function test_VoteReplay_CommitmentIsBoundToTheDispute() public view {
        bytes32 a = court.hashVote(1, client, DisputeCourt.Vote.Client, SALT);
        bytes32 b = court.hashVote(2, client, DisputeCourt.Vote.Client, SALT);
        assertTrue(a != b);
    }

    /// @dev Someone who sees the random number in the mempool cannot join or leave the pool to change the draw.
    function test_DrawFrontRunning_PoolIsFrozenForTheDraw() public {
        _addJurors(5);
        Escrow escrow = _submittedJob(1, 1 ether);
        uint256 id = _dispute(escrow, 0);
        uint256 requestId = court.getDispute(id).requestId;
        uint256 word = 12_345;

        uint256 snapshot = vm.snapshotState();
        randomness.fulfillWith(requestId, word);
        address[] memory expected = court.getDispute(id).jurors;
        vm.revertToState(snapshot);

        vm.prank(expected[0]);
        vm.expectRevert(DisputeCourt.DrawPending.selector);
        court.unstake(STAKE);
        for (uint256 i; i < 10; ++i) {
            _stake(makeAddr(string.concat("sybil", vm.toString(i))), STAKE);
        }
        randomness.fulfillWith(requestId, word);
        assertEq(court.getDispute(id).jurors, expected);
    }

    // ------------------------------------------------------------ owner powers

    /// @dev The owner tries everything it can; the money still goes where the escrow says.
    function test_MaliciousOwner_CannotTakeOrFreezeFunds() public {
        _addJurors(3);
        Escrow escrow = _submittedJob(2, 1 ether);
        uint256 id = _dispute(escrow, 0);

        vm.startPrank(owner);
        factory.pause();
        factory.setFee(500);
        factory.setTreasury(owner);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.claimAfterReview(0);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.approve(0);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.refundExpired(1);
        vm.expectRevert(Escrow.OnlyParty.selector);
        escrow.proposeSettlement(0);
        vm.expectRevert(Escrow.OnlyCourt.selector);
        escrow.rule(0, Ruling.ClientWins);
        vm.expectRevert(Escrow.NothingToWithdraw.selector);
        escrow.withdraw(owner);
        vm.expectRevert(DisputeCourt.OnlyDeployer.selector);
        court.setFactory(owner);
        vm.expectRevert(DisputeCourt.OnlyRandomness.selector);
        court.fulfillRandomness(1, 1);
        vm.stopPrank();

        address[] memory drawn = _draw(id);
        DisputeCourt.Vote v = DisputeCourt.Vote.Client;
        _vote(id, drawn, v, v, v);
        skip(14 days + 1);
        vm.startPrank(client);
        escrow.refundExpired(1);
        escrow.withdraw(client);
        vm.stopPrank();
        assertEq(address(escrow).balance, 0);
        assertEq(client.balance, 1000 ether - ARB_FEE);
    }

    function test_UnauthorizedCalls_AreAllRejected() public {
        Escrow escrow = _submittedJob(2, 1 ether);
        Escrow orphan = _freshUninitialized();
        vm.startPrank(stranger);
        vm.expectRevert(Escrow.OnlyFactory.selector);
        orphan.initialize(_emptyInit());
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.approve(0);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.openDispute{ value: ARB_FEE }(0, "x");
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.refundExpired(1);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.extendDeadline(1, type(uint64).max);
        vm.expectRevert(Escrow.OnlyClient.selector);
        escrow.cancelUnaccepted();
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.submitWork(1, "x", HASH);
        vm.expectRevert(Escrow.OnlyFreelancer.selector);
        escrow.claimAfterReview(0);
        vm.expectRevert(Escrow.OnlyParty.selector);
        escrow.acceptSettlement(0, 0);
        vm.expectRevert(Escrow.OnlyCourt.selector);
        escrow.rule(0, Ruling.Split);
        vm.stopPrank();
    }

    function _emptyInit() private pure returns (IEscrow.InitParams memory p) { }

    /// @dev A clone nobody initialized, made outside the factory.
    function _freshUninitialized() private returns (Escrow clone) {
        address implementation = factory.escrowImplementation();
        bytes memory code = abi.encodePacked(
            hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", implementation, hex"5af43d82803e903d91602b57fd5bf3"
        );
        assembly {
            clone := create(0, add(code, 32), mload(code))
        }
    }
}
