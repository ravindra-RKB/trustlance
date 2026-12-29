// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IEscrowFactory {
    /// @notice True only for escrow clones created by this factory.
    function isEscrow(address account) external view returns (bool);
}
