// SPDX-License-Identifier: MIT
// The one function TrustLance needs from @chainlink/contracts@1.5.0 IVRFCoordinatorV2Plus.
pragma solidity 0.8.30;

import { VRFV2PlusClient } from "./VRFV2PlusClient.sol";

interface IVRFCoordinatorV2Plus {
    function requestRandomWords(VRFV2PlusClient.RandomWordsRequest calldata req)
        external
        returns (uint256 requestId);
}
