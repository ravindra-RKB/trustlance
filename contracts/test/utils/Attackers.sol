// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

import { DisputeCourt } from "../../src/DisputeCourt.sol";
import { Escrow } from "../../src/Escrow.sol";

/// @dev Freelancer contract that calls back into the escrow while it is being paid.
contract ReentrantFreelancer {
    Escrow public escrow;
    bytes public payload;
    bool public swallowError;
    bool public reentryBlocked;
    uint256 public received;

    function setUp(Escrow escrow_, bytes calldata payload_, bool swallowError_) external {
        escrow = escrow_;
        payload = payload_;
        swallowError = swallowError_;
    }

    function run(address target, bytes calldata data) external {
        (bool ok, bytes memory result) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }

    receive() external payable {
        received += msg.value;
        (bool ok,) = address(escrow).call(payload);
        if (!ok) {
            reentryBlocked = true;
            require(swallowError, "reentry failed");
        }
    }
}

/// @dev Juror contract that re-enters `withdrawEth`.
contract ReentrantJuror {
    DisputeCourt public immutable COURT;
    uint256 public received;

    constructor(DisputeCourt court) {
        COURT = court;
    }

    function run(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "call failed");
    }

    receive() external payable {
        received += msg.value;
        try COURT.withdrawEth(address(this)) { } catch { }
    }
}

/// @dev Contract without a receive function.
contract RejectsEth {
    function run(address target, bytes calldata data) external {
        (bool ok, bytes memory result) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }
}

/// @dev Takes 1% of every transfer.
contract FeeOnTransferToken is ERC20("Taxed", "TAX") {
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            super._update(from, address(0), value / 100);
            value -= value / 100;
        }
        super._update(from, to, value);
    }
}

/// @dev Returns false instead of reverting.
contract FalseReturningToken {
    mapping(address => uint256) public balanceOf;

    function transferFrom(address, address, uint256) external pure returns (bool) {
        return false;
    }
}

/// @dev Behaves like USDT: `transfer` and `transferFrom` return nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }

    function transferFrom(address from, address to, uint256 amount) external {
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

/// @dev Calls an arbitrary target on every transfer, like an ERC-777 hook.
contract HookToken is ERC20("Hook", "HOOK") {
    address public target;
    bytes public payload;
    bool public hookSucceeded;

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setHook(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && from != address(0)) (hookSucceeded,) = target.call(payload);
    }
}
