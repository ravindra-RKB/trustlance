// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestToken
/// @notice Valueless ERC-20 with an open faucet. Used for the juror stake token (TLJ) and a mock stablecoin.
contract TestToken is ERC20 {
    uint8 private immutable _decimals;

    /// @notice Amount minted by each `faucet` call, in base units.
    uint256 public immutable faucetAmount;

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint256 faucetAmount_)
        ERC20(name_, symbol_)
    {
        _decimals = decimals_;
        faucetAmount = faucetAmount_;
    }

    /// @notice Mints `faucetAmount` test tokens to the caller.
    function faucet() external {
        _mint(msg.sender, faucetAmount);
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }
}
