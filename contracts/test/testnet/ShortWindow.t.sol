// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {TacForgeFactoryShortWindowTestnet} from "../../testnet/short-window/TacForgeFactoryShortWindowTestnet.sol";

/// The testnet-only short-window factory refuses every chain but Sepolia. (testnet/short-window/generate.py --check
/// proves its source differs from src/ only in the mint window, names, imports and this guard.)
contract ShortWindowTest is Test {
    function test_refuses_mainnet() public {
        vm.chainId(1);
        vm.expectRevert(TacForgeFactoryShortWindowTestnet.TestnetOnly.selector);
        new TacForgeFactoryShortWindowTestnet(address(1), address(2), bytes32(0), address(3), address(4), address(5), address(6));
    }
}
