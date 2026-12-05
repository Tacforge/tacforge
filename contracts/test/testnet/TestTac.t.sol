// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {TestTac} from "../../testnet/TestTac.sol";

contract TestTacTest is Test {
    TestTac t;

    function setUp() public {
        t = new TestTac();
        vm.warp(1_700_000_000);
    }

    function test_labelled_and_18_decimals() public view {
        assertEq(t.symbol(), "tTAC");
        assertEq(t.name(), "Test TAC (Sepolia testnet, no value)");
        assertEq(t.decimals(), 18);
        assertEq(t.totalSupply(), 0);
    }

    function test_faucet_once_per_hour_per_address() public {
        vm.prank(address(1));
        t.faucet();
        assertEq(t.balanceOf(address(1)), 100e18);
        vm.prank(address(1));
        vm.expectRevert(abi.encodeWithSelector(TestTac.FaucetCooldown.selector, block.timestamp + 1 hours));
        t.faucet();
        vm.prank(address(2));
        t.faucet(); // another address is not affected
        vm.warp(block.timestamp + 1 hours);
        vm.prank(address(1));
        t.faucet();
        assertEq(t.balanceOf(address(1)), 200e18);
    }
}
