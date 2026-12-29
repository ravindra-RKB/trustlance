// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";
import { IEscrow } from "../../src/interfaces/IEscrow.sol";
import { Base } from "../utils/Base.t.sol";
import { Handler } from "./Handler.sol";

contract InvariantsTest is Base {
    Handler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new Handler(factory, court, randomness, usdc, tlj, treasury);
        targetContract(address(handler));
    }

    function _balance(Escrow escrow) private view returns (uint256) {
        address token = escrow.token();
        return token == address(0) ? address(escrow).balance : IERC20(token).balanceOf(address(escrow));
    }

    /// @dev Key invariant 1: an escrow always holds enough to pay everything it owes.
    function invariant_EscrowIsAlwaysSolvent() public view {
        for (uint256 i; i < handler.escrowCount(); ++i) {
            Escrow escrow = handler.escrows(i);
            assertGe(_balance(escrow), escrow.lockedAmount() + escrow.totalCredits(), "insolvent");
        }
    }

    /// @dev Key invariant 2: no milestone is paid twice. A final state is reached once and never left, and the
    ///      money released equals the sum of the milestones that are final.
    function invariant_NoMilestoneIsPaidTwice() public view {
        for (uint256 i; i < handler.escrowCount(); ++i) {
            Escrow escrow = handler.escrows(i);
            IEscrow.Milestone[] memory ms = escrow.getMilestones();
            uint256 open;
            uint256 released;
            for (uint256 j; j < ms.length; ++j) {
                assertLe(handler.timesClosed(escrow, j), 1, "closed twice");
                bool isOpen = ms[j].state == IEscrow.MilestoneState.Funded
                    || ms[j].state == IEscrow.MilestoneState.Submitted
                    || ms[j].state == IEscrow.MilestoneState.Disputed;
                if (isOpen) open += ms[j].amount;
                else released += ms[j].amount;
            }
            assertEq(escrow.lockedAmount(), open, "locked amount");
            assertEq(escrow.totalCredits() + handler.withdrawn(escrow), released, "released amount");
        }
    }

    /// @dev Every unit deposited is either still in the escrow or was withdrawn by someone credited for it.
    function invariant_MoneyIsConserved() public view {
        for (uint256 i; i < handler.escrowCount(); ++i) {
            Escrow escrow = handler.escrows(i);
            assertEq(_balance(escrow) + handler.withdrawn(escrow), handler.deposited(escrow), "conservation");
            uint256 credits = escrow.credits(treasury);
            for (uint256 j; j < 4; ++j) {
                credits += escrow.credits(handler.parties(j));
            }
            assertEq(credits, escrow.totalCredits(), "credits");
            assertEq(escrow.closed(), escrow.lockedAmount() == 0, "closed flag");
        }
    }

    /// @dev The court can always return every stake and pay every ETH credit.
    function invariant_CourtIsAlwaysSolvent() public view {
        uint256 staked = court.carryOver();
        uint256 eth;
        for (uint256 i; i < 6; ++i) {
            DisputeCourt.Juror memory juror = court.getJuror(handler.jurors(i));
            assertLe(juror.locked, juror.staked, "locked above staked");
            staked += juror.staked;
            eth += court.ethCredits(handler.jurors(i));
        }
        for (uint256 i; i < 4; ++i) {
            eth += court.ethCredits(handler.parties(i));
        }
        uint256 pending;
        for (uint256 id = 1; id <= court.disputeCount(); ++id) {
            DisputeCourt.Dispute memory d = court.getDispute(id);
            if (d.phase != DisputeCourt.Phase.Resolved) eth += ARB_FEE;
            if (d.requestId != 0) ++pending;
        }
        assertEq(tlj.balanceOf(address(court)), staked, "stake");
        assertEq(address(court).balance, eth, "eth");
        assertEq(court.pendingDraws(), pending, "pending draws");
    }

    /// @dev Whatever happened before, every open milestone can still be closed and every escrow emptied.
    function afterInvariant() public {
        for (uint256 id = 1; id <= court.disputeCount(); ++id) {
            DisputeCourt.Dispute memory d = court.getDispute(id);
            if (d.phase == DisputeCourt.Phase.Resolved) continue;
            uint256 end = d.phase == DisputeCourt.Phase.Drawing ? d.createdAt + DRAW_TIMEOUT : d.revealEndsAt;
            if (block.timestamp < end) vm.warp(end);
            court.finalize(id);
        }
        skip(60 days);
        for (uint256 i; i < handler.escrowCount(); ++i) {
            Escrow escrow = handler.escrows(i);
            if (!escrow.accepted()) {
                if (!escrow.closed()) {
                    vm.prank(escrow.client());
                    escrow.cancelUnaccepted();
                }
            } else {
                IEscrow.Milestone[] memory ms = escrow.getMilestones();
                for (uint256 j; j < ms.length; ++j) {
                    if (ms[j].state == IEscrow.MilestoneState.Funded) {
                        vm.prank(escrow.client());
                        escrow.refundExpired(j);
                    } else if (ms[j].state == IEscrow.MilestoneState.Submitted) {
                        vm.prank(escrow.freelancer());
                        escrow.claimAfterReview(j);
                    }
                }
            }
            for (uint256 j; j < 5; ++j) {
                address account = j == 4 ? treasury : handler.parties(j);
                if (escrow.credits(account) == 0) continue;
                vm.prank(account);
                escrow.withdraw(account);
            }
            assertEq(_balance(escrow), 0, "funds stuck");
        }
    }
}
