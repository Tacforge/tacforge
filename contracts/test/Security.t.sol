// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {TestDeploy} from "./TestDeploy.sol";
import {Test} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeActivator} from "../src/TacForgeActivator.sol";
import {Treasury} from "../src/Treasury.sol";
import {IConfidentialRouter} from "../src/interfaces/ITacit.sol";
import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";
import {ReentrantTAC, MockPool, MockPublicAmm, MockRouter, MockTAC} from "./mocks/Mocks.sol";

/// G9: reentrancy guards hold even if TAC called back into TacForge (the real TAC has no hooks, docs/TAC.md:148).
contract ReentrancyTest is Test {
    ReentrantTAC internal tac;
    MockPool internal pool;
    MockPublicAmm internal amm;
    TacForgeFactory internal factory;
    TacForgeMint internal m;
    bytes32 internal constant TAC_ID = keccak256("TAC asset id");

    function setUp() public {
        tac = new ReentrantTAC();
        pool = new MockPool();
        amm = new MockPublicAmm(pool);
        pool.setPublicAmm(address(amm));
        pool.registerAsset(TAC_ID, address(tac), 1e10);
        factory = TestDeploy.factory(address(new Treasury(address(this))), address(tac), TAC_ID, address(pool), address(amm));
        tac.mint(address(this), 1_000e18);
        tac.approve(address(factory), type(uint256).max);
        (address ma,) = factory.createLaunch(TacForgeFactory.LaunchParams("Re", "RE", ""));
        m = TacForgeMint(ma);
        tac.approve(address(m), type(uint256).max);
    }

    function test_G9_mintCannotBeReentered() public {
        tac.arm(address(m), abi.encodeCall(TacForgeMint.mint, (address(this))));
        m.mint(address(this));
        assertFalse(tac.lastCallOk(), "reentrant mint must fail");
        assertEq(bytes4(tac.lastRet()), ReentrancyGuardTransient.Reentrancy.selector);
        assertEq(m.minted(), 1);
    }

    function test_G9_refundCannotBeReentered() public {
        m.mint(address(this));
        vm.warp(m.DEADLINE() + 1);
        TacForgeToken(address(m.TOKEN())).approve(address(m), type(uint256).max);
        tac.arm(address(m), abi.encodeCall(TacForgeMint.refund, (1e18)));
        m.refund(10_000e18);
        assertFalse(tac.lastCallOk(), "reentrant refund must fail");
        assertEq(bytes4(tac.lastRet()), ReentrancyGuardTransient.Reentrancy.selector);
    }

    function test_G9_factoryCannotBeReentered() public {
        tac.arm(address(factory), abi.encodeCall(TacForgeFactory.createLaunch, (TacForgeFactory.LaunchParams("X", "X", ""))));
        factory.createLaunch(TacForgeFactory.LaunchParams("Y", "Y", ""));
        assertFalse(tac.lastCallOk());
        assertEq(bytes4(tac.lastRet()), ReentrancyGuardTransient.Reentrancy.selector);
        assertEq(factory.launchCount(), 2);
    }

    function test_G9_treasuryWithdrawCannotBeReentered() public {
        Treasury tr = new Treasury(address(this));
        tac.mint(address(tr), 10e18);
        tac.arm(address(tr), abi.encodeCall(Treasury.withdraw, (address(tac), address(this), 1e18)));
        tr.withdraw(address(tac), address(this), 1e18);
        assertFalse(tac.lastCallOk());
        assertEq(tac.balanceOf(address(tr)), 9e18);
    }
}

/// Factory input checks, the v0 caps and constructor sanity.
contract FactoryTest is Base {
    function _create(TacForgeFactory.LaunchParams memory p) internal {
        tac.mint(creator, 20e18);
        vm.prank(creator);
        tac.approve(address(factory), 20e18);
        vm.prank(creator);
        factory.createLaunch(p);
    }

    function test_v0_launchCapIs25() public {
        for (uint256 i; i < 25; ++i) {
            _launch();
        }
        assertEq(factory.launchCount(), 25);
        tac.mint(creator, 20e18);
        vm.prank(creator);
        tac.approve(address(factory), 20e18);
        TacForgeFactory.LaunchParams memory p = _params();
        vm.prank(creator);
        vm.expectRevert(TacForgeFactory.LaunchCapReached.selector);
        factory.createLaunch(p);
    }

    function test_v0_noCreatorPriceChoice_everyLaunchIsFixedAt025() public {
        // The creator has no price parameter at all; every launch reads the same constants.
        _create(_params());
        _create(TacForgeFactory.LaunchParams("Other Name", "OTH", "ipfs://x"));
        for (uint256 i; i < factory.launchCount(); ++i) {
            TacForgeMint l = TacForgeMint(factory.launches(i));
            assertEq(l.PRICE(), 0.25e18);
            assertEq(l.FEE(), 0.0025e18);
        }
    }

    function test_launchFeeGoesToTreasury() public {
        uint256 before = tac.balanceOf(address(treasury));
        _launch();
        assertEq(tac.balanceOf(address(treasury)) - before, 20e18);
    }

    function test_launchWithoutFeeReverts() public {
        TacForgeFactory.LaunchParams memory p = _params();
        vm.prank(creator);
        vm.expectRevert();
        factory.createLaunch(p);
    }

    function test_nameRules() public {
        string[6] memory bad = ["", "Tacit Token", "TACIT TOKEN", "tAcIt ToKeN", "123456789012345678901234567890123", ""];
        for (uint256 i; i < 5; ++i) {
            TacForgeFactory.LaunchParams memory p = TacForgeFactory.LaunchParams(bad[i], "SYM", "");
            tac.mint(creator, 20e18);
            vm.prank(creator);
            tac.approve(address(factory), 20e18);
            vm.prank(creator);
            vm.expectRevert(TacForgeFactory.BadName.selector);
            factory.createLaunch(p);
        }
        _create(TacForgeFactory.LaunchParams("Tacit Tokens", "SYM", "")); // not the canonical name
        _create(TacForgeFactory.LaunchParams("Tacit_Token", "SYM", ""));
    }

    function test_reservedNamesAndTickersRejected() public {
        string[9] memory badNames =
            ["TacForge", "tacforge", "My TACFORGE coin", "xTacForgex", "Official", "OFFICIAL TOKEN", "the official one", "tacit token", "TACIT TOKEN"];
        for (uint256 i; i < badNames.length; ++i) {
            assertTrue(factory.isReservedName(badNames[i]), badNames[i]);
            TacForgeFactory.LaunchParams memory p = TacForgeFactory.LaunchParams(badNames[i], "SYM", "");
            tac.mint(creator, 20e18);
            vm.prank(creator);
            tac.approve(address(factory), 20e18);
            vm.prank(creator);
            vm.expectRevert(TacForgeFactory.BadName.selector);
            factory.createLaunch(p);
        }
        string[3] memory badSymbols = ["TAC", "tac", "Tac"];
        for (uint256 i; i < badSymbols.length; ++i) {
            assertTrue(factory.isReservedSymbol(badSymbols[i]));
            TacForgeFactory.LaunchParams memory p = TacForgeFactory.LaunchParams("Fine Name", badSymbols[i], "");
            tac.mint(creator, 20e18);
            vm.prank(creator);
            tac.approve(address(factory), 20e18);
            vm.prank(creator);
            vm.expectRevert(TacForgeFactory.BadSymbol.selector);
            factory.createLaunch(p);
        }
        // Near misses are allowed.
        assertFalse(factory.isReservedName("Tac Forger")); // "tac forger" doesn't contain "tacforge"
        assertFalse(factory.isReservedName("Officiant"));
        assertFalse(factory.isReservedSymbol("TACO"));
        assertFalse(factory.isReservedSymbol("TA"));
        _create(TacForgeFactory.LaunchParams("Taco Coin", "TACO", ""));
    }

    function test_symbolAndUriRules() public {
        TacForgeFactory.LaunchParams memory p = TacForgeFactory.LaunchParams("Name", "", "");
        tac.mint(creator, 60e18);
        vm.prank(creator);
        tac.approve(address(factory), 60e18);
        vm.prank(creator);
        vm.expectRevert(TacForgeFactory.BadSymbol.selector);
        factory.createLaunch(p);
        p.symbol = "TWELVECHARSX";
        vm.prank(creator);
        vm.expectRevert(TacForgeFactory.BadSymbol.selector);
        factory.createLaunch(p);
        p.symbol = "ELEVENCHARS";
        p.metadataURI = string(new bytes(257));
        vm.prank(creator);
        vm.expectRevert(TacForgeFactory.BadURI.selector);
        factory.createLaunch(p);
        p.metadataURI = string(new bytes(256));
        vm.prank(creator);
        factory.createLaunch(p);
    }

    function test_launchRecordsAndEvent() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        assertTrue(factory.isLaunch(address(m)));
        assertEq(factory.launches(0), address(m));
        assertEq(address(m.TOKEN()), address(t));
        assertEq(t.MINT(), address(m));
        assertEq(t.CONFIDENTIAL_POOL(), address(pool));
        assertEq(t.name(), "Forge Test");
        assertEq(t.symbol(), "FRG");
        assertEq(m.metadataURI(), "ipfs://meta");
        assertEq(m.FACTORY(), address(factory));
        assertEq(m.DEADLINE(), block.timestamp + 7 days);
        assertEq(m.FEE(), 0.0025e18);
        (bool registered, address underlying,,,,) = pool.assets(m.TOKEN_ASSET_ID());
        assertTrue(registered);
        assertEq(underlying, address(t));
    }

    function test_constructorRejectsBadConfig() public {
        TacForgeMint mi = TacForgeMint(factory.MINT_IMPLEMENTATION());
        TacForgeToken ti = TacForgeToken(factory.TOKEN_IMPLEMENTATION());
        vm.expectRevert(TacForgeFactory.BadConfig.selector);
        new TacForgeFactory(address(0), address(tac), TAC_ID, address(pool), address(amm), address(mi), address(ti));
        vm.expectRevert(TacForgeFactory.BadConfig.selector);
        new TacForgeFactory(address(treasury), address(tac), keccak256("not TAC"), address(pool), address(amm), address(mi), address(ti));
        address otherToken = address(new MockTAC());
        vm.expectRevert(TacForgeFactory.BadConfig.selector);
        new TacForgeFactory(address(treasury), otherToken, TAC_ID, address(pool), address(amm), address(mi), address(ti));
        // r10: implementations that name another factory (here: the existing one) are refused.
        vm.expectRevert(TacForgeFactory.BadConfig.selector);
        new TacForgeFactory(address(treasury), address(tac), TAC_ID, address(pool), address(amm), address(mi), address(ti));
    }

    /// r10: implementations wired to a different pool or AMM than the factory's are refused.
    function test_constructorRejectsMismatchedImplementations() public {
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 2);
        TacForgeMint mi = new TacForgeMint(predicted, address(tac), TAC_ID, address(pool), address(0xBEEF));
        TacForgeToken ti = new TacForgeToken(address(pool), predicted);
        vm.expectRevert(TacForgeFactory.BadConfig.selector);
        new TacForgeFactory(address(treasury), address(tac), TAC_ID, address(pool), address(amm), address(mi), address(ti));
    }

    /// Slither (r10) flags the implementation arguments as lacking a zero-check. The constructor reads their getters,
    /// which revert on an address with no code, so a zero or codeless implementation can't produce a factory.
    function test_constructorRejectsZeroOrCodelessImplementations() public {
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 2);
        TacForgeMint mi = new TacForgeMint(predicted, address(tac), TAC_ID, address(pool), address(amm));
        TacForgeToken ti = new TacForgeToken(address(pool), predicted);
        vm.expectRevert();
        new TacForgeFactory(address(treasury), address(tac), TAC_ID, address(pool), address(amm), address(0), address(ti));
        vm.expectRevert();
        new TacForgeFactory(address(treasury), address(tac), TAC_ID, address(pool), address(amm), address(mi), address(0));
        vm.expectRevert();
        new TacForgeFactory(address(treasury), address(tac), TAC_ID, address(pool), address(amm), address(mi), makeAddr("eoa"));
    }

    function test_tokenConstructorRejectsZeroAddresses() public {
        vm.expectRevert(TacForgeToken.ZeroAddress.selector);
        new TacForgeToken(address(0), address(this));
        vm.expectRevert(TacForgeToken.ZeroAddress.selector);
        new TacForgeToken(address(pool), address(0));
    }

    function test_mintConstructorRejectsBadConfig() public {
        vm.expectRevert(TacForgeMint.BadConfig.selector);
        new TacForgeMint(address(this), address(0), TAC_ID, address(pool), address(amm));
        vm.expectRevert(TacForgeMint.BadConfig.selector);
        new TacForgeMint(address(this), address(tac), TAC_ID, address(pool), address(0));
        vm.expectRevert(TacForgeMint.BadConfig.selector);
        new TacForgeMint(address(0), address(tac), TAC_ID, address(pool), address(amm));
    }
}

/// The activator (SPEC §6.2), against a router stand-in whose escrow is the router itself.
contract ActivatorTest is Base {
    MockRouter internal router;
    TacForgeActivator internal activator;
    TacForgeMint internal m;
    TacForgeToken internal t;
    address internal user = makeAddr("user");
    address internal bot = makeAddr("bot");

    function setUp() public override {
        super.setUp();
        router = new MockRouter();
        activator = new TacForgeActivator(address(router), address(tac));
        (m, t) = _launch();
    }

    function _recipe(uint256 tip) internal view returns (IConfidentialRouter.ExitRecipe memory r) {
        r.exitedAsset = TAC_ID;
        r.finalRecipient = user;
        r.deadline = uint64(block.timestamp + 1 hours);
        r.calls = new IConfidentialRouter.ExitCall[](2);
        r.calls[0] = IConfidentialRouter.ExitCall({
            target: address(m),
            value: 0,
            token: address(tac),
            amount: PRICE + PRICE / 100,
            push: false,
            data: abi.encodeCall(TacForgeMint.mint, (user))
        });
        r.calls[1] = IConfidentialRouter.ExitCall({
            target: address(activator),
            value: 0,
            token: address(tac),
            amount: tip,
            push: true,
            data: abi.encodeCall(TacForgeActivator.creditTip, (user))
        });
        r.sweepTokens = new address[](1);
        r.sweepTokens[0] = address(tac);
        r.minOuts = new uint256[](1);
    }

    function test_activatorRunsRecipeAndPaysTipToBot() public {
        uint256 tip = 0.3e18;
        tac.mint(address(router), PRICE + PRICE / 100 + tip + 1e18); // the escrow, funded by the exit
        vm.prank(bot);
        uint256 paid = activator.activate(_recipe(tip));
        assertEq(paid, tip);
        assertEq(tac.balanceOf(bot), tip);
        assertEq(t.balanceOf(user), MINT_SIZE, "tokens went straight to the user");
        assertEq(tac.balanceOf(user), 1e18, "leftover swept to the user");
        assertEq(tac.balanceOf(address(activator)), 0, "activator holds nothing");
    }

    function test_directRouterActivationReturnsTipToUser() public {
        uint256 tip = 0.3e18;
        tac.mint(address(router), PRICE + PRICE / 100 + tip);
        vm.prank(bot);
        router.activateExit(_recipe(tip)); // bypassing the activator
        assertEq(tac.balanceOf(user), tip, "tip refunded to the user");
        assertEq(tac.balanceOf(bot), 0);
        assertEq(tac.balanceOf(address(activator)), 0);
    }

    function test_graduatingMintThroughRouterSweepsBountyToUser() public {
        _mintMany(m, 0, MINTS - 1);
        uint256 tip = 0.3e18;
        tac.mint(address(router), PRICE + PRICE / 100 + tip);
        vm.prank(bot);
        activator.activate(_recipe(tip));
        assertTrue(m.graduated());
        assertEq(tac.balanceOf(user), 2.625e18, "bounty paid to the escrow, swept to the user");
        assertEq(tac.balanceOf(bot), tip);
    }

    function test_zeroTipAndNoopCredit() public {
        tac.mint(address(router), PRICE + PRICE / 100);
        vm.prank(bot);
        assertEq(activator.activate(_recipe(0)), 0);
        activator.creditTip(user); // nothing held, nothing happens
        assertEq(t.balanceOf(user), MINT_SIZE);
    }

    function test_badRefundAddressRejected() public {
        tac.mint(address(activator), 1e18);
        vm.expectRevert(TacForgeActivator.BadRefundAddress.selector);
        activator.creditTip(address(0));
        vm.expectRevert(TacForgeActivator.BadRefundAddress.selector);
        activator.creditTip(address(activator));
    }

    function test_activateCannotBeReentered() public {
        IConfidentialRouter.ExitRecipe memory inner = _recipe(0);
        IConfidentialRouter.ExitRecipe memory outer = _recipe(0);
        outer.calls = new IConfidentialRouter.ExitCall[](1);
        outer.calls[0] = IConfidentialRouter.ExitCall({
            target: address(activator),
            value: 0,
            token: address(0),
            amount: 0,
            push: false,
            data: abi.encodeCall(TacForgeActivator.activate, (inner))
        });
        vm.prank(bot);
        vm.expectRevert(TacForgeActivator.Reentered.selector);
        activator.activate(outer);
    }

    function test_constructorRejectsZero() public {
        vm.expectRevert(TacForgeActivator.BadConfig.selector);
        new TacForgeActivator(address(0), address(tac));
    }

    function test_G9_activatorHasNoOrigin() public view {
        assertFalse(_hasOpcode(address(activator).code, 0x32));
    }
}
