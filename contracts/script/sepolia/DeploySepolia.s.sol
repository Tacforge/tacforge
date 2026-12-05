// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Treasury} from "../../src/Treasury.sol";
import {TacForgeFactory} from "../../src/TacForgeFactory.sol";
import {TacForgeMint} from "../../src/TacForgeMint.sol";
import {TacForgeToken} from "../../src/TacForgeToken.sol";
import {IConfidentialPool} from "../../src/interfaces/ITacit.sol";
import {TacForgeFactoryShortWindowTestnet} from "../../testnet/short-window/TacForgeFactoryShortWindowTestnet.sol";
import {TacForgeMintShortWindowTestnet} from "../../testnet/short-window/TacForgeMintShortWindowTestnet.sol";

/// @title DeploySepolia (r10): TacForge's clone-based mainnet contracts, unchanged, on Sepolia (public testnet demo).
/// @notice Same contracts and the same deploy shape as script/Deploy.s.sol (implementations first, then the factory);
///         only the Tacit addresses differ (Tacit's own contracts deployed to Sepolia from source, docs/SEPOLIA.md) and
///         TAC is tTAC. Reuses the r9 Sepolia Treasury (owned by the 2-of-3 Safe; its code is unchanged in r10).
///         Also deploys the TESTNET-ONLY short-window factory (30-minute mint window) used to demonstrate refunds.
///         Refuses any chain but Sepolia. (The r9 version of this script is at commit e132faf.)
contract DeploySepolia is Script {
    address public constant CONFIDENTIAL_POOL = 0xF7FE2Cfa2bf72DdFE1dDb034297206A1B63951A5;
    address public constant PUBLIC_AMM = 0x95d389dDb80c2d3253D947991a628D3Cc737Df84;
    address public constant TAC = 0x18717d3E72e07e7BF7d28F2224b416C6A10ce800; // tTAC, NOT TAC
    bytes32 public constant TAC_ASSET_ID = 0x2580eb68d10fbe12ef4a6b0546dee5bee25f89e888f9433c4ed4dd06ff2a079a;
    address public constant TREASURY = 0x92AdA49A208487B7EC0087E0A91931C5462A7072;
    address public constant SAFE = 0x34200221A631B48663A421b951494b8da10AF8f1; // Sepolia 2-of-3 Safe

    function run() external returns (TacForgeFactory factory, TacForgeFactoryShortWindowTestnet shortFactory) {
        require(block.chainid == 11155111, "Sepolia only");
        (bool registered, address underlying,,,,) = IConfidentialPool(CONFIDENTIAL_POOL).assets(TAC_ASSET_ID);
        require(registered && underlying == TAC, "tTAC not registered");
        require(Treasury(TREASURY).owner() == SAFE, "Treasury owner is the Safe");

        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        // Exactly script/Deploy.s.sol's shape: two locked implementations naming the factory, then the factory.
        address predicted = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + 2);
        TacForgeMint mi = new TacForgeMint(predicted, TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM);
        TacForgeToken ti = new TacForgeToken(CONFIDENTIAL_POOL, predicted);
        factory = new TacForgeFactory(TREASURY, TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM, address(mi), address(ti));
        require(address(factory) == predicted, "factory prediction");
        // Testnet only: the same, with a 30-minute mint window, fees to the same Treasury.
        address predictedShort = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + 2);
        TacForgeMintShortWindowTestnet smi =
            new TacForgeMintShortWindowTestnet(predictedShort, TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM);
        TacForgeToken sti = new TacForgeToken(CONFIDENTIAL_POOL, predictedShort);
        shortFactory = new TacForgeFactoryShortWindowTestnet(
            TREASURY, TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM, address(smi), address(sti)
        );
        require(address(shortFactory) == predictedShort, "short factory prediction");
        vm.stopBroadcast();

        require(factory.TREASURY() == TREASURY && factory.POOL() == CONFIDENTIAL_POOL && factory.TAC() == TAC, "wiring");
        require(mi.initialized() && ti.initialized() && smi.initialized() && sti.initialized(), "implementations locked");
        require(factory.launchCount() == 0 && shortFactory.launchCount() == 0, "fresh factories");
        console.log("TacForgeMint impl                 ", address(mi));
        console.log("TacForgeToken impl                ", address(ti));
        console.log("TacForgeFactory                   ", address(factory));
        console.log("ShortWindow mint impl (testnet)   ", address(smi));
        console.log("ShortWindow token impl (testnet)  ", address(sti));
        console.log("TacForgeFactoryShortWindowTestnet ", address(shortFactory));
    }
}
