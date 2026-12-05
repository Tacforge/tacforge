// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {TestTac} from "../../testnet/TestTac.sol";

/// Sepolia demo only: deploys tTAC (testnet stand-in for TAC, public faucet, no owner). Refuses any other chain.
contract DeployTestTac is Script {
    function run() external returns (TestTac t) {
        require(block.chainid == 11155111, "Sepolia only");
        vm.startBroadcast();
        t = new TestTac();
        vm.stopBroadcast();
        console2.log("tTAC:", address(t));
    }
}
