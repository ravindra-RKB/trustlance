// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Initializable } from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

import { Escrow } from "../../src/Escrow.sol";
import { EscrowFactory } from "../../src/EscrowFactory.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import { Base } from "../utils/Base.t.sol";

contract EscrowFactoryTest is Base {
    function test_Constructor_SetsConfiguration() public view {
        assertEq(factory.owner(), owner);
        assertEq(factory.treasury(), treasury);
        assertEq(factory.court(), address(court));
        assertEq(factory.feeBps(), FEE_BPS);
        assertEq(address(reputation.factory()), address(factory));
    }

    function test_Constructor_RejectsBadConfiguration() public {
        vm.expectRevert(EscrowFactory.ZeroAddress.selector);
        new EscrowFactory(owner, address(0), address(court), FEE_BPS);
        vm.expectRevert(EscrowFactory.ZeroAddress.selector);
        new EscrowFactory(owner, treasury, address(0), FEE_BPS);
        vm.expectRevert(EscrowFactory.FeeTooHigh.selector);
        new EscrowFactory(owner, treasury, address(court), 501);
    }

    function test_CreateJob_LocksEthInItsOwnClone() public {
        Escrow a = _createEthJob(3, 1 ether);
        Escrow b = _createEthJob(1, 2 ether);

        assertTrue(address(a) != address(b));
        assertEq(address(a).balance, 3 ether);
        assertEq(address(b).balance, 2 ether);
        assertEq(address(factory).balance, 0);
        assertTrue(factory.isEscrow(address(a)));
        assertFalse(factory.isEscrow(factory.escrowImplementation()));
        assertEq(factory.jobCount(), 2);

        Escrow.Job memory job = a.getJob();
        assertEq(job.client, client);
        assertEq(job.freelancer, freelancer);
        assertEq(job.token, address(0));
        assertEq(job.treasury, treasury);
        assertEq(job.feeBps, FEE_BPS);
        assertEq(job.reviewPeriod, REVIEW);
        assertEq(job.lockedAmount, 3 ether);
        assertEq(a.getMilestones().length, 3);
    }

    function test_CreateJob_LocksTokens() public {
        Escrow escrow = _createTokenJob(2, 500e6);
        assertEq(usdc.balanceOf(address(escrow)), 1000e6);
        assertEq(usdc.balanceOf(client), 0);
        assertEq(escrow.token(), address(usdc));
    }

    function test_CreateJob_EmitsMetadataAndTerms() public {
        EscrowFactory.JobParams memory p = _params(1, 1 ether);
        address next = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        vm.expectEmit(address(factory));
        emit EscrowFactory.JobCreated(1, next, client, freelancer, address(0), 1 ether, p.metadata);
        vm.expectEmit(address(factory));
        emit EscrowFactory.JobTerms(next, FEE_BPS, REVIEW, p.amounts, p.deadlines);
        vm.prank(client);
        factory.createJob{ value: 1 ether }(p);
    }

    /// @dev Sending tokens to the predictable clone address in advance must not block job creation.
    function test_CreateJob_IgnoresTokensSentToTheCloneInAdvance() public {
        address next = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        deal(address(usdc), next, 1);
        Escrow escrow = _createTokenJob(1, 100e6);
        assertEq(address(escrow), next);
        assertEq(usdc.balanceOf(address(escrow)), 100e6 + 1);
    }

    function _expectCreateRevert(EscrowFactory.JobParams memory p, uint256 value, bytes4 err) private {
        vm.prank(client);
        vm.expectRevert(err);
        factory.createJob{ value: value }(p);
    }

    function test_CreateJob_RevertsOnWrongEthAmount() public {
        EscrowFactory.JobParams memory p = _params(1, 1 ether);
        _expectCreateRevert(p, 1 ether - 1, EscrowFactory.WrongEthAmount.selector);
        _expectCreateRevert(p, 1 ether + 1, EscrowFactory.WrongEthAmount.selector);
        p.token = address(usdc);
        _expectCreateRevert(p, 1, EscrowFactory.WrongEthAmount.selector);
    }

    function test_CreateJob_RevertsOnBadMilestones() public {
        EscrowFactory.JobParams memory p = _params(0, 0);
        _expectCreateRevert(p, 0, EscrowFactory.InvalidMilestones.selector);
        p = _params(21, 1);
        _expectCreateRevert(p, 21, EscrowFactory.InvalidMilestones.selector);
        p = _params(2, 1);
        p.deadlines = new uint64[](1);
        _expectCreateRevert(p, 2, EscrowFactory.InvalidMilestones.selector);
        p = _params(2, 1);
        p.amounts[1] = 0;
        _expectCreateRevert(p, 1, EscrowFactory.InvalidMilestones.selector);
    }

    function test_CreateJob_RevertsOnBadDeadlines() public {
        EscrowFactory.JobParams memory p = _params(2, 1);
        p.deadlines[0] = uint64(block.timestamp);
        _expectCreateRevert(p, 2, EscrowFactory.InvalidDeadline.selector);
        p = _params(2, 1);
        p.deadlines[1] = p.deadlines[0] - 1;
        _expectCreateRevert(p, 2, EscrowFactory.InvalidDeadline.selector);
    }

    function test_CreateJob_RevertsOnOtherBadParams() public {
        EscrowFactory.JobParams memory p = _params(1, 1);
        p.token = address(tlj);
        _expectCreateRevert(p, 0, EscrowFactory.TokenNotAllowed.selector);
        p = _params(1, 1);
        p.freelancer = client;
        _expectCreateRevert(p, 1, EscrowFactory.InvalidFreelancer.selector);
        p = _params(1, 1);
        p.reviewPeriod = 1 days - 1;
        _expectCreateRevert(p, 1, EscrowFactory.InvalidReviewPeriod.selector);
        p.reviewPeriod = 30 days + 1;
        _expectCreateRevert(p, 1, EscrowFactory.InvalidReviewPeriod.selector);
        p = _params(1, 1);
        p.metadata = "";
        _expectCreateRevert(p, 1, EscrowFactory.InvalidMetadata.selector);
        p.metadata = string(new bytes(8193));
        _expectCreateRevert(p, 1, EscrowFactory.InvalidMetadata.selector);
    }

    function test_CreateJob_RevertsWhenFeeRoseAboveClientLimit() public {
        EscrowFactory.JobParams memory p = _params(1, 1);
        vm.prank(owner);
        factory.setFee(FEE_BPS + 1);
        _expectCreateRevert(p, 1, EscrowFactory.FeeTooHigh.selector);
    }

    function test_Fee_HasHardMaximum() public {
        vm.startPrank(owner);
        factory.setFee(500);
        assertEq(factory.feeBps(), 500);
        vm.expectRevert(EscrowFactory.FeeTooHigh.selector);
        factory.setFee(501);
        vm.stopPrank();
    }

    function test_OwnerSettings_DoNotTouchExistingJobs() public {
        Escrow escrow = _submittedJob(1, 1 ether);
        vm.startPrank(owner);
        factory.setFee(500);
        factory.setTreasury(stranger);
        factory.pause();
        vm.stopPrank();

        vm.prank(client);
        escrow.approve(0);
        assertEq(escrow.credits(freelancer), 0.99 ether);
        assertEq(escrow.credits(treasury), 0.01 ether);
        assertEq(escrow.credits(stranger), 0);

        vm.prank(freelancer);
        escrow.withdraw(freelancer);
        assertEq(freelancer.balance, 1.99 ether);
    }

    function test_DisallowingToken_DoesNotTouchExistingJobs() public {
        Escrow escrow = _createTokenJob(1, 100e6);
        vm.prank(owner);
        factory.setTokenAllowed(address(usdc), false);
        vm.startPrank(client);
        escrow.cancelUnaccepted();
        escrow.withdraw(client);
        assertEq(usdc.balanceOf(client), 100e6);
        vm.stopPrank();
    }

    function test_Pause_OnlyBlocksNewJobs() public {
        vm.prank(owner);
        factory.pause();
        EscrowFactory.JobParams memory p = _params(1, 1);
        _expectCreateRevert(p, 1, Pausable.EnforcedPause.selector);
        vm.prank(owner);
        factory.unpause();
        _createEthJob(1, 1);
    }

    function test_OwnerFunctions_RejectOthers() public {
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger);
        vm.startPrank(stranger);
        vm.expectRevert(err);
        factory.setFee(0);
        vm.expectRevert(err);
        factory.setTreasury(stranger);
        vm.expectRevert(err);
        factory.setTokenAllowed(address(tlj), true);
        vm.expectRevert(err);
        factory.pause();
        vm.expectRevert(err);
        factory.unpause();
        vm.stopPrank();
    }

    function test_OwnerFunctions_RejectZeroAddress() public {
        vm.startPrank(owner);
        vm.expectRevert(EscrowFactory.ZeroAddress.selector);
        factory.setTreasury(address(0));
        vm.expectRevert(EscrowFactory.ZeroAddress.selector);
        factory.setTokenAllowed(address(0), true);
        vm.stopPrank();
    }

    function test_Ownership_TransfersInTwoSteps() public {
        vm.prank(owner);
        factory.transferOwnership(stranger);
        assertEq(factory.owner(), owner);
        vm.prank(stranger);
        factory.acceptOwnership();
        assertEq(factory.owner(), stranger);
    }

    function test_Initialize_CannotRunTwiceOrOnImplementation() public {
        Escrow escrow = _createEthJob(1, 1 ether);
        IEscrow.InitParams memory p;
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        escrow.initialize(p);
        Escrow implementation = Escrow(factory.escrowImplementation());
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        implementation.initialize(p);
    }
}
