// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";

/// r10: a factory takes two locked implementations that name it as their only initialiser, so they are deployed first,
/// against the factory's predicted address (the calling contract's next-but-two CREATE).
library TestDeploy {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function factory(address treasury, address tac, bytes32 tacAssetId, address pool, address amm)
        internal
        returns (TacForgeFactory)
    {
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 2);
        TacForgeMint mi = new TacForgeMint(predicted, tac, tacAssetId, pool, amm);
        TacForgeToken ti = new TacForgeToken(pool, predicted);
        TacForgeFactory f = new TacForgeFactory(treasury, tac, tacAssetId, pool, amm, address(mi), address(ti));
        require(address(f) == predicted, "factory address prediction");
        return f;
    }
}
