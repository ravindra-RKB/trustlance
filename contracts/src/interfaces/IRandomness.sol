// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Source of unpredictable numbers used to draw jurors.
/// @dev The provider must answer in a later call, never inside `requestRandomness`.
interface IRandomnessProvider {
    /// @return requestId Non-zero id passed back to `IRandomnessConsumer.fulfillRandomness`.
    function requestRandomness() external returns (uint256 requestId);
}

/// @notice Contract that receives a random word from an `IRandomnessProvider`.
interface IRandomnessConsumer {
    function fulfillRandomness(uint256 requestId, uint256 randomWord) external;
}
