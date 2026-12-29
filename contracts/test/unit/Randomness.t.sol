// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import { Test } from "forge-std/Test.sol";

import { IRandomnessConsumer, IRandomnessProvider } from "../../src/interfaces/IRandomness.sol";
import { VRFV2PlusClient } from "../../src/interfaces/chainlink/VRFV2PlusClient.sol";
import { ChainlinkVRFAdapter } from "../../src/randomness/ChainlinkVRFAdapter.sol";
import { MockRandomness } from "../../src/randomness/MockRandomness.sol";
import { TestToken } from "../../src/tokens/TestToken.sol";

contract FakeCoordinator {
    VRFV2PlusClient.RandomWordsRequest public last;

    function requestRandomWords(VRFV2PlusClient.RandomWordsRequest calldata req) external returns (uint256) {
        last = req;
        return 77;
    }

    function answer(ChainlinkVRFAdapter adapter, uint256 requestId, uint256 word) external {
        uint256[] memory words = new uint256[](1);
        words[0] = word;
        adapter.rawFulfillRandomWords(requestId, words);
    }
}

contract Consumer is IRandomnessConsumer {
    uint256 public requestId;
    uint256 public word;

    function fulfillRandomness(uint256 requestId_, uint256 word_) external {
        requestId = requestId_;
        word = word_;
    }

    function request(IRandomnessProvider provider) external returns (uint256) {
        return provider.requestRandomness();
    }
}

contract RandomnessTest is Test {
    FakeCoordinator internal coordinator = new FakeCoordinator();
    Consumer internal consumer = new Consumer();
    ChainlinkVRFAdapter internal adapter;

    function setUp() public {
        adapter = new ChainlinkVRFAdapter(address(coordinator), keccak256("lane"), 42, 3, 1_000_000);
    }

    function test_Adapter_ForwardsRequestAndAnswer() public {
        adapter.setConsumer(address(consumer));
        assertEq(consumer.request(adapter), 77);

        (
            bytes32 keyHash,
            uint256 subId,
            uint16 confirmations,
            uint32 gasLimit,
            uint32 words,
            bytes memory extra
        ) = coordinator.last();
        assertEq(keyHash, keccak256("lane"));
        assertEq(subId, 42);
        assertEq(confirmations, 3);
        assertEq(gasLimit, 1_000_000);
        assertEq(words, 1);
        assertEq(extra, abi.encodeWithSelector(VRFV2PlusClient.EXTRA_ARGS_V1_TAG, false));

        coordinator.answer(adapter, 77, 999);
        assertEq(consumer.requestId(), 77);
        assertEq(consumer.word(), 999);
    }

    function test_Adapter_AccessControl() public {
        vm.expectRevert(ChainlinkVRFAdapter.OnlyConsumer.selector);
        adapter.requestRandomness();
        vm.expectRevert(ChainlinkVRFAdapter.OnlyCoordinator.selector);
        adapter.rawFulfillRandomWords(1, new uint256[](1));

        vm.prank(address(consumer));
        vm.expectRevert(ChainlinkVRFAdapter.OnlyDeployer.selector);
        adapter.setConsumer(address(consumer));
        vm.expectRevert(ChainlinkVRFAdapter.ZeroAddress.selector);
        adapter.setConsumer(address(0));
        adapter.setConsumer(address(consumer));
        vm.expectRevert(ChainlinkVRFAdapter.ConsumerAlreadySet.selector);
        adapter.setConsumer(address(this));
    }

    function test_Adapter_RejectsZeroCoordinator() public {
        vm.expectRevert(ChainlinkVRFAdapter.ZeroAddress.selector);
        new ChainlinkVRFAdapter(address(0), 0, 0, 0, 0);
    }

    function test_Mock_AnswersOnceAndOnlyKnownRequests() public {
        MockRandomness mock = new MockRandomness();
        uint256 id = consumer.request(mock);
        mock.fulfill(id);
        assertEq(consumer.requestId(), id);
        vm.expectRevert(MockRandomness.UnknownRequest.selector);
        mock.fulfill(id);
        id = consumer.request(mock);
        mock.fulfillWith(id, 5);
        assertEq(consumer.word(), 5);
    }

    function test_Mock_RefusesOtherChains() public {
        vm.chainId(11_155_111);
        vm.expectRevert(MockRandomness.LocalChainOnly.selector);
        new MockRandomness();
    }

    function test_TestToken_Faucet() public {
        TestToken token = new TestToken("Mock USD", "mUSD", 6, 1000e6);
        token.faucet();
        assertEq(token.balanceOf(address(this)), 1000e6);
        assertEq(token.decimals(), 6);
    }
}
