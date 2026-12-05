// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base} from "./Base.t.sol";
import {Vm} from "forge-std/Vm.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {Treasury} from "../src/Treasury.sol";
import {Ownable} from "solady/auth/Ownable.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

/// Calls `mint` twice in one transaction, on one launch or two.
contract DoubleMinter {
    function mintTwice(TacForgeMint a, TacForgeMint b, address tac, uint256 cost) external {
        (bool ok,) = tac.call(abi.encodeWithSignature("approve(address,uint256)", address(a), cost * 2));
        require(ok);
        (ok,) = tac.call(abi.encodeWithSignature("approve(address,uint256)", address(b), cost * 2));
        require(ok);
        a.mint(address(this));
        b.mint(address(this));
    }
}

/// One test (or more) per guarantee in docs/SPEC.md §3.
contract GuaranteesTest is Base {
    TacForgeMint internal m;
    TacForgeToken internal t;

    function setUp() public override {
        super.setUp();
        (m, t) = _launch();
    }

    /*──────── G1: supply fixed at 21,000,000; no one can mint more ────────*/

    function test_G1_supplyIsExactly21MillionAllHeldByMintContract() public view {
        assertEq(t.totalSupply(), 21_000_000e18);
        assertEq(t.balanceOf(address(m)), 21_000_000e18);
        assertEq(t.decimals(), 18);
    }

    function test_G1_tokenHasNoMintOrBurnEntryPoint() public {
        bytes4[4] memory sels = [
            bytes4(keccak256("mint(address,uint256)")),
            bytes4(keccak256("burn(address,uint256)")),
            bytes4(keccak256("burn(uint256)")),
            bytes4(keccak256("burnFrom(address,uint256)"))
        ];
        for (uint256 i; i < sels.length; ++i) {
            (bool ok,) = address(t).call(abi.encodeWithSelector(sels[i], address(this), 1e18));
            assertFalse(ok, "unexpected mint/burn entry point");
        }
        assertEq(t.totalSupply(), 21_000_000e18);
    }

    function test_G1_supplyUnchangedAcrossGraduation() public {
        _mintMany(m, 0, MINTS);
        assertTrue(m.graduated());
        assertEq(t.totalSupply(), 21_000_000e18);
    }

    function test_G1_supplyUnchangedAcrossRefunds() public {
        _mintMany(m, 0, 10);
        vm.warp(m.DEADLINE() + 1);
        for (uint256 i; i < 10; ++i) {
            vm.prank(_minter(i));
            t.approve(address(m), MINT_SIZE);
            vm.prank(_minter(i));
            m.refund(MINT_SIZE);
        }
        assertEq(t.totalSupply(), 21_000_000e18);
        assertEq(t.balanceOf(address(m)), 21_000_000e18);
    }

    /*──────── G2: no presale or team allocation; creator pays the same price ────────*/

    function test_G2_creatorStartsWithNoTokens() public view {
        assertEq(t.balanceOf(creator), 0);
        assertEq(m.CREATOR(), creator);
    }

    function test_G2_creatorMintsAtTheSamePriceAsEveryone() public {
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(creator, cost);
        vm.prank(creator);
        tac.approve(address(m), cost);
        vm.prank(creator);
        m.mint(creator);
        assertEq(t.balanceOf(creator), MINT_SIZE);
        assertEq(tac.balanceOf(creator), 0);

        address stranger = makeAddr("stranger");
        _mintAs(m, stranger);
        assertEq(t.balanceOf(stranger), MINT_SIZE);
        assertEq(tac.balanceOf(stranger), 0);
    }

    function test_G2_mintTakesNoAmount() public {
        (bool ok,) = address(m).call(abi.encodeWithSignature("mint(address,uint256)", address(this), 2));
        assertFalse(ok);
    }

    /*──────── G3: no admin powers over a launched token ────────*/

    function test_G3_noAdminEntryPointsOnTokenOrMint() public {
        bytes[] memory calls = new bytes[](11);
        calls[0] = abi.encodeWithSignature("owner()");
        calls[1] = abi.encodeWithSignature("pause()");
        calls[2] = abi.encodeWithSignature("unpause()");
        calls[3] = abi.encodeWithSignature("transferOwnership(address)", address(this));
        calls[4] = abi.encodeWithSignature("blacklist(address)", address(this));
        calls[5] = abi.encodeWithSignature("setFee(uint256)", 0);
        calls[6] = abi.encodeWithSignature("setPrice(uint256)", 1);
        calls[7] = abi.encodeWithSignature("upgradeTo(address)", address(this));
        calls[8] = abi.encodeWithSignature("upgradeToAndCall(address,bytes)", address(this), "");
        calls[9] = abi.encodeWithSignature("setTreasury(address)", address(this));
        calls[10] = abi.encodeWithSignature("lock()");
        for (uint256 i; i < calls.length; ++i) {
            (bool okT,) = address(t).call(calls[i]);
            (bool okM,) = address(m).call(calls[i]);
            assertFalse(okT, "token admin entry point");
            assertFalse(okM, "mint admin entry point");
        }
    }

    function test_G3_onlyMintContractCanUnlockToken() public {
        vm.expectRevert(TacForgeToken.OnlyMint.selector);
        t.unlock();
        vm.prank(creator);
        vm.expectRevert(TacForgeToken.OnlyMint.selector);
        t.unlock();
        vm.prank(address(factory));
        vm.expectRevert(TacForgeToken.OnlyMint.selector);
        t.unlock();
    }

    function test_G3_noDelegatecallOrSelfdestruct() public view {
        // r10: every launch is two EIP-1167 clones. Their whole code is the standard 45-byte forwarder with the
        // implementation address fixed inside it, so there is no slot, admin or function that could repoint them.
        assertEq(address(m).code, _eip1167(factory.MINT_IMPLEMENTATION()), "launch is an exact EIP-1167 clone");
        assertEq(address(t).code, _eip1167(factory.TOKEN_IMPLEMENTATION()), "token is an exact EIP-1167 clone");
        // The implementations, the factory and the Treasury embed no other contract's creation code, so a byte walk is
        // reliable on all of them: none can DELEGATECALL or SELFDESTRUCT.
        address[4] memory cs = [factory.MINT_IMPLEMENTATION(), factory.TOKEN_IMPLEMENTATION(), address(factory), address(treasury)];
        for (uint256 i; i < cs.length; ++i) {
            assertFalse(_hasOpcode(cs[i].code, 0xf4), "DELEGATECALL");
            assertFalse(_hasOpcode(cs[i].code, 0xff), "SELFDESTRUCT");
        }
        assertFalse(_sourcesContain("delegatecall"), "delegatecall in sources");
        assertFalse(_sourcesContain("selfdestruct"), "selfdestruct in sources");
    }

    /// r10: implementations are locked; a launch's initialisers ran once, in the factory's transaction, and can't run again.
    function test_G3_initialisersOnceOnlyAndImplementationsLocked() public {
        TacForgeMint mi = TacForgeMint(factory.MINT_IMPLEMENTATION());
        TacForgeToken ti = TacForgeToken(factory.TOKEN_IMPLEMENTATION());
        assertTrue(mi.initialized() && ti.initialized() && m.initialized() && t.initialized());
        // Even the factory itself can't initialise the implementations or re-initialise a launch.
        vm.startPrank(address(factory));
        vm.expectRevert(TacForgeMint.AlreadyInitialized.selector);
        mi.initialize(t, creator, "");
        vm.expectRevert(TacForgeToken.AlreadyInitialized.selector);
        ti.initialize("X", "X", address(this));
        vm.expectRevert(TacForgeMint.AlreadyInitialized.selector);
        m.initialize(t, creator, "");
        vm.expectRevert(TacForgeToken.AlreadyInitialized.selector);
        t.initialize("X", "X", address(this));
        vm.stopPrank();
        // Anyone else is refused before the flag is even read.
        vm.expectRevert(TacForgeMint.OnlyFactory.selector);
        mi.initialize(t, creator, "");
        vm.expectRevert(TacForgeToken.OnlyFactory.selector);
        ti.initialize("X", "X", address(this));
        // The implementations never hold a launch: no token, no supply, no deadline.
        assertEq(address(mi.TOKEN()), address(0));
        assertEq(ti.totalSupply(), 0);
        assertEq(mi.DEADLINE(), 0);
    }

    function _eip1167(address impl) internal pure returns (bytes memory) {
        return abi.encodePacked(hex"363d3d373d3d3d363d73", impl, hex"5af43d82803e903d91602b57fd5bf3");
    }

    /*──────── G4: mints never exceed MINTS; escrow covers every refund ────────*/

    function test_G4_mintCountNeverExceedsCap() public {
        _mintMany(m, 0, MINTS);
        assertEq(m.minted(), MINTS);
        address late = _minter(9999);
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(late, cost);
        vm.prank(late);
        tac.approve(address(m), cost);
        vm.prank(late);
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.mint(late);
        assertEq(m.minted(), MINTS);
    }

    function test_G4_escrowHoldsExactlyPriceAndFeePerMint() public {
        _mintMany(m, 0, 37);
        assertEq(tac.balanceOf(address(m)), 37 * (PRICE + PRICE / 100));
    }

    /*──────── G5: graduation automatic, atomic, once; pool opens at the spec price ────────*/

    function test_G5_graduatesExactlyOnceInTheLastMint() public {
        _mintMany(m, 0, MINTS - 1);
        assertFalse(m.graduated());
        assertFalse(t.unlocked());
        assertEq(m.lpShares(), 0);

        vm.recordLogs();
        _mintAs(m, _minter(MINTS - 1));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 graduations;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(m) && logs[i].topics[0] == TacForgeMint.Graduated.selector) {
                ++graduations;
                assertEq(logs[i].topics[1], m.POOL_ID());
            }
        }
        assertEq(graduations, 1, "exactly one Graduated event");

        assertTrue(m.graduated());
        assertTrue(t.unlocked());
        uint256 shares = m.lpShares();
        assertGt(shares, 0);

        // A later mint attempt can't graduate again.
        address late = _minter(7777);
        tac.mint(late, 10e18);
        vm.prank(late);
        tac.approve(address(m), 10e18);
        vm.prank(late);
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.mint(late);
        assertEq(m.lpShares(), shares);
    }

    function test_G5_poolOpensAtSpecPriceAndReserves() public {
        _mintMany(m, 0, MINTS);
        (uint256 tokenReserve, uint256 tacReserve, uint256 totalShares) = _poolState(m);
        assertEq(tokenReserve, 10_500_000e18 / 1e10, "token reserve");
        // TAC reserve = 1,050 × 0.25 = 262.5 TAC: the mint price only (the fees are the bounty).
        assertEq(tacReserve, PRICE * MINTS / 1e10, "TAC reserve");
        assertEq(tacReserve, 262.5e18 / 1e10);
        // Opening price: 262.5 TAC / 10,500,000 tokens = 0.000025 TAC per token = exactly 0.25 TAC per 10,000-token mint.
        assertEq(tacReserve * 1e18 / tokenReserve, 0.000025e18);
        assertEq(tacReserve * MINT_SIZE, PRICE * tokenReserve, "opens at exactly the mint price");
        assertEq(m.lpShares(), 5_250_000_000_000 - 1000, "isqrt(1.05e15 * 2.625e10) = 5.25e12, exact");
        assertEq(totalShares, m.lpShares() + 1000);
        assertEq(m.lpShares(), FixedPointMathLib.sqrt(tokenReserve * tacReserve) - 1000);
        // Everything raised went to the pool (or the 2.625 TAC bounty); nothing stays behind.
        assertEq(tac.balanceOf(address(m)), 0);
        assertEq(t.balanceOf(address(m)), 0);
    }

    function test_G5_graduatesIntoAPreCreatedEmptySlot() public {
        pool.createPair(m.TOKEN_ASSET_ID(), TAC_ID, 30, 0, bytes32(0), 0);
        _mintMany(m, 0, MINTS);
        assertTrue(m.graduated());
        (, uint256 tacReserve,) = _poolState(m);
        assertEq(tacReserve, 262.5e18 / 1e10);
    }

    /// G16: a pre-seeded pool makes the founding add fail. The last mint still succeeds, the launch goes pending
    /// (nothing unlocked, no bounty), and when the retry window ends every minter is refunded in full.
    function test_G16_preSeededPoolMakesGraduationPending_thenRefundsInFull() public {
        // Impossible on the real pool (G10/G14 block funding it); forced here.
        (bytes32 lo, bytes32 hi) =
            m.TOKEN_ASSET_ID() < TAC_ID ? (m.TOKEN_ASSET_ID(), TAC_ID) : (TAC_ID, m.TOKEN_ASSET_ID());
        pool.forceSeed(m.POOL_ID(), lo, hi, 30, 1e12, 1e12, 1e12);
        _mintMany(m, 0, MINTS - 1);
        address last = _minter(MINTS - 1);
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(last, cost);
        vm.prank(last);
        tac.approve(address(m), cost);
        vm.prank(last);
        m.mint(last);
        assertFalse(m.graduated());
        assertTrue(m.graduationPending());
        assertFalse(t.unlocked(), "nothing unlocked");
        assertEq(m.minted(), MINTS);
        assertEq(tac.balanceOf(last), 0, "no bounty for a failed graduation");
        assertEq(tac.balanceOf(address(m)), cost * MINTS, "every TAC paid in is still escrowed");

        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1);
        for (uint256 i; i < MINTS; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            assertEq(m.refund(MINT_SIZE), cost);
        }
        assertEq(tac.balanceOf(address(m)), 0);
    }

    /*──────── G6: liquidity can never be withdrawn ────────*/

    function test_G6_noOneCanRemoveTheLockedLiquidity() public {
        _mintMany(m, 0, MINTS);
        uint256 shares = m.lpShares();
        bytes32 assetId = m.TOKEN_ASSET_ID();
        assertEq(pool.lpShares(m.POOL_ID(), address(m)), shares);
        assertEq(amm.lpOperator(address(m)), address(0));

        address attacker = makeAddr("attacker");
        vm.prank(attacker);
        vm.expectRevert(); // not owner, not operator
        amm.removeLiquidityPublicFrom(assetId, TAC_ID, 30, shares, 0, 0, 0, address(m), attacker);
        vm.prank(creator);
        vm.expectRevert();
        amm.removeLiquidityPublicFrom(assetId, TAC_ID, 30, shares, 0, 0, 0, address(m), creator);
        assertEq(pool.lpShares(m.POOL_ID(), address(m)), shares);
    }

    function test_G6_mintContractExposesNoLiquidityMovingFunction() public {
        _mintMany(m, 0, MINTS);
        bytes[] memory calls = new bytes[](5);
        calls[0] = abi.encodeWithSignature("removeLiquidity(uint256)", 1);
        calls[1] = abi.encodeWithSignature("withdraw(address,uint256)", address(this), 1);
        calls[2] = abi.encodeWithSignature("approveLpOperator(address)", address(this));
        calls[3] = abi.encodeWithSignature("shieldShares(bytes32,uint256,bytes32)", m.POOL_ID(), 1, bytes32(0));
        calls[4] = abi.encodeWithSignature("execute(address,bytes)", address(amm), "");
        for (uint256 i; i < calls.length; ++i) {
            (bool ok,) = address(m).call(calls[i]);
            assertFalse(ok);
        }
        assertEq(amm.lpOperator(address(m)), address(0));
    }

    /*──────── G7: the team can only touch the Treasury, owned by a multisig ────────*/

    function test_G7_treasuryOnlyOwnerCanWithdraw() public {
        assertEq(tac.balanceOf(address(treasury)), 20e18, "launch fee");
        vm.prank(creator);
        vm.expectRevert(Ownable.Unauthorized.selector);
        treasury.withdraw(address(tac), creator, 1);

        vm.prank(multisig);
        treasury.withdraw(address(tac), multisig, 5e18);
        assertEq(tac.balanceOf(multisig), 5e18);
    }

    function test_G7_treasuryOwnershipCannotBeRenounced() public {
        vm.prank(multisig);
        vm.expectRevert(Treasury.CannotRenounce.selector);
        treasury.renounceOwnership();
        assertEq(treasury.owner(), multisig);
    }

    function test_G7_treasuryAddressIsImmutableEverywhere() public view {
        assertEq(factory.TREASURY(), address(treasury));
        // A launch holds no Treasury address at all: none of its TAC can go there.
        (bool ok,) = address(m).staticcall(abi.encodeWithSignature("TREASURY()"));
        assertFalse(ok, "mint contract has no TREASURY");
    }

    /*──────── G8: exactly 20,000 per mint; one mint per launch per transaction ────────*/

    function test_G8_everyMintIsExactly20000() public {
        for (uint256 i; i < 25; ++i) {
            uint256 before = t.balanceOf(address(m));
            _mintAs(m, _minter(i));
            assertEq(t.balanceOf(_minter(i)), MINT_SIZE);
            assertEq(before - t.balanceOf(address(m)), MINT_SIZE);
        }
    }

    function test_G8_secondMintInTheSameTransactionReverts() public {
        DoubleMinter d = new DoubleMinter();
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(address(d), cost * 2);
        vm.expectRevert(TacForgeMint.OneMintPerTransaction.selector);
        d.mintTwice(m, m, address(tac), cost);
        assertEq(m.minted(), 0);
    }

    function test_G8_oneMintEachOnTwoLaunchesInOneTransactionIsAllowed() public {
        (TacForgeMint m2,) = _launch();
        DoubleMinter d = new DoubleMinter();
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(address(d), cost * 2);
        d.mintTwice(m, m2, address(tac), cost);
        assertEq(m.minted(), 1);
        assertEq(m2.minted(), 1);
    }

    function test_G8_badRecipientsRejected() public {
        uint256 cost = PRICE + PRICE / 100;
        address who = makeAddr("who");
        tac.mint(who, cost);
        vm.prank(who);
        tac.approve(address(m), cost);
        vm.startPrank(who);
        vm.expectRevert(TacForgeMint.BadRecipient.selector);
        m.mint(address(0));
        vm.expectRevert(TacForgeMint.BadRecipient.selector);
        m.mint(address(m));
        vm.expectRevert(TacForgeMint.BadRecipient.selector);
        m.mint(address(pool));
        vm.stopPrank();
    }

    /*──────── G9: no tx.origin anywhere ────────*/

    function test_G9_noTxOrigin() public view {
        assertFalse(_hasOpcode(address(t).code, 0x32), "token ORIGIN");
        assertFalse(_hasOpcode(address(treasury).code, 0x32), "treasury ORIGIN");
        assertFalse(_sourcesContain("tx.origin"), "tx.origin in sources");
    }

    /*──────── G10: no deposit into Tacit's pool until graduation ────────*/

    function test_G10_wrapRevertsBeforeGraduation() public {
        _mintAs(m, _minter(0));
        bytes32 assetId = m.TOKEN_ASSET_ID();
        vm.startPrank(_minter(0));
        t.approve(address(pool), MINT_SIZE);
        // The pool pulls with Solady SafeTransferLib (ReflectionLib.sol:469), which reports our revert as TransferFromFailed.
        vm.expectRevert(SafeTransferLib.TransferFromFailed.selector);
        pool.wrap(assetId, MINT_SIZE, bytes32(uint256(1)));
        vm.expectRevert(TacForgeToken.PrivateTransfersLockedUntilGraduation.selector);
        t.transfer(address(pool), 1);
        vm.stopPrank();
    }

    function test_G10_wrapWorksAfterGraduation() public {
        _mintMany(m, 0, MINTS);
        vm.startPrank(_minter(0));
        t.approve(address(pool), MINT_SIZE);
        pool.wrap(m.TOKEN_ASSET_ID(), MINT_SIZE, bytes32(uint256(1)));
        vm.stopPrank();
        assertEq(t.balanceOf(_minter(0)), 0);
    }

    /*──────── G11: no EIP-1271 ────────*/

    function test_G11_noContractValidatesSignatures() public view {
        address[4] memory cs = [address(factory), address(m), address(t), address(treasury)];
        for (uint256 i; i < 4; ++i) {
            (bool ok, bytes memory ret) =
                cs[i].staticcall(abi.encodeWithSignature("isValidSignature(bytes32,bytes)", bytes32(0), ""));
            assertTrue(!ok || ret.length < 32 || bytes4(ret) != bytes4(0x1626ba7e), "EIP-1271 implemented");
        }
    }

    /*──────── G13: failed launches refund ────────*/

    function test_G13_refundReturnsFullPriceAndFeeToEveryMinter() public {
        uint256 n = 40;
        _mintMany(m, 0, n);
        uint256 cost = PRICE + PRICE / 100;
        vm.warp(m.DEADLINE() + 1);
        for (uint256 i; i < n; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            uint256 out = m.refund(MINT_SIZE);
            assertEq(out, cost);
            assertEq(tac.balanceOf(who), cost);
            assertEq(t.balanceOf(who), 0);
        }
        assertEq(tac.balanceOf(address(m)), 0, "escrow fully returned");
        assertEq(tac.balanceOf(address(treasury)), 20e18, "treasury kept only the launch fee");
        assertTrue(m.refunding());
    }

    function test_G13_partialRefundsAddUp() public {
        _mintAs(m, _minter(0));
        vm.warp(m.DEADLINE() + 1);
        address who = _minter(0);
        vm.prank(who);
        t.approve(address(m), MINT_SIZE);
        uint256 total;
        uint256[3] memory parts = [uint256(7_000e18), 3e18, MINT_SIZE - 7_000e18 - 3e18];
        for (uint256 i; i < 3; ++i) {
            vm.prank(who);
            total += m.refund(parts[i]);
        }
        assertEq(total, PRICE + PRICE / 100);
    }

    function test_G13_cannotOpenRefundsBeforeDeadlineWithoutRetirement() public {
        _mintAs(m, _minter(0));
        vm.expectRevert(TacForgeMint.NotFailed.selector);
        m.openRefunds();
        vm.warp(m.DEADLINE()); // the deadline itself is still open
        vm.expectRevert(TacForgeMint.NotFailed.selector);
        m.openRefunds();
        assertFalse(m.refundable());
    }

    function test_G13_anyoneOpensRefundsAfterDeadline_once() public {
        vm.warp(m.DEADLINE() + 1);
        assertTrue(m.refundable());
        vm.prank(makeAddr("anyone"));
        vm.expectEmit(address(m));
        emit TacForgeMint.RefundsOpened(true, false, false);
        m.openRefunds();
        assertTrue(m.refunding());
        vm.expectRevert(TacForgeMint.RefundsOpen.selector);
        m.openRefunds();
    }

    function test_G13_noMintAfterDeadline() public {
        vm.warp(m.DEADLINE() + 1);
        address who = makeAddr("who");
        tac.mint(who, 10e18);
        vm.prank(who);
        tac.approve(address(m), 10e18);
        vm.prank(who);
        vm.expectRevert(TacForgeMint.MintClosed.selector);
        m.mint(who);
    }

    function test_G13_mintOnTheDeadlineSecondStillWorks() public {
        vm.warp(m.DEADLINE());
        _mintAs(m, _minter(0));
        assertEq(m.minted(), 1);
    }

    function test_G13_noMintOnceRefundsOpen() public {
        vm.warp(m.DEADLINE() + 1);
        m.openRefunds();
        vm.warp(m.DEADLINE() - 1); // even if time somehow moved back, the latch holds
        assertTrue(m.refundable(), "refund mode is latched");
        address who = makeAddr("who");
        tac.mint(who, 10e18);
        vm.prank(who);
        tac.approve(address(m), 10e18);
        vm.prank(who);
        vm.expectRevert(TacForgeMint.RefundsOpen.selector);
        m.mint(who);
    }

    function test_G13_poolRetirementOpensRefundsImmediatelyAndStopsMints() public {
        _mintMany(m, 0, 3);
        pool.setSuccessor(makeAddr("successor"));
        assertTrue(m.refundable());

        address who = makeAddr("who");
        tac.mint(who, 10e18);
        vm.prank(who);
        tac.approve(address(m), 10e18);
        vm.prank(who);
        vm.expectRevert(TacForgeMint.PoolRetired.selector);
        m.mint(who);

        vm.prank(_minter(1));
        t.approve(address(m), MINT_SIZE);
        vm.prank(_minter(1));
        vm.expectEmit(address(m));
        emit TacForgeMint.RefundsOpened(false, true, false);
        uint256 out = m.refund(MINT_SIZE); // refund opens refund mode itself
        assertEq(out, PRICE + PRICE / 100);
    }

    function test_G13_noRefundBeforeFailureOrAfterGraduation() public {
        _mintAs(m, _minter(0));
        vm.prank(_minter(0));
        t.approve(address(m), MINT_SIZE);
        vm.prank(_minter(0));
        vm.expectRevert(TacForgeMint.NotFailed.selector);
        m.refund(MINT_SIZE);

        _mintMany(m, 1, MINTS - 1);
        assertTrue(m.graduated());
        assertFalse(m.refundable());
        vm.warp(m.DEADLINE() + 1);
        vm.prank(_minter(0));
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.refund(MINT_SIZE);
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.openRefunds();
    }

    function test_G13_zeroRefundReverts() public {
        vm.warp(m.DEADLINE() + 1);
        vm.expectRevert(TacForgeMint.ZeroAmount.selector);
        m.refund(0);
    }

    function test_G13_cannotRefundMoreThanHeld() public {
        _mintAs(m, _minter(0));
        vm.warp(m.DEADLINE() + 1);
        vm.prank(_minter(0));
        t.approve(address(m), 2 * MINT_SIZE);
        vm.prank(_minter(0));
        vm.expectRevert();
        m.refund(MINT_SIZE + 1);
    }

    /*──────── G14: no transfers before graduation ────────*/

    function test_G14_transferBetweenHoldersRevertsBeforeGraduation() public {
        _mintAs(m, _minter(0));
        address bob = makeAddr("bob");
        vm.prank(_minter(0));
        vm.expectRevert(TacForgeToken.TokensLockedUntilGraduation.selector);
        t.transfer(bob, 1);

        vm.prank(_minter(0));
        t.approve(bob, MINT_SIZE);
        vm.prank(bob);
        vm.expectRevert(TacForgeToken.TokensLockedUntilGraduation.selector);
        t.transferFrom(_minter(0), bob, 1);

        vm.prank(_minter(0));
        vm.expectRevert(TacForgeToken.TokensLockedUntilGraduation.selector);
        t.transfer(address(amm), 1); // no outside market, including Tacit's public AMM
        assertEq(t.balanceOf(_minter(0)), MINT_SIZE);
    }

    function test_G14_refundStillWorksWhileLocked() public {
        _mintAs(m, _minter(0));
        assertFalse(t.unlocked());
        vm.warp(m.DEADLINE() + 1);
        vm.prank(_minter(0));
        t.approve(address(m), MINT_SIZE);
        vm.prank(_minter(0));
        m.refund(MINT_SIZE);
        assertEq(t.balanceOf(_minter(0)), 0);
        assertFalse(t.unlocked(), "a failed launch never unlocks");
    }

    function test_G14_transfersWorkAfterGraduation() public {
        _mintMany(m, 0, MINTS);
        address bob = makeAddr("bob");
        vm.prank(_minter(0));
        t.transfer(bob, 1_000e18);
        assertEq(t.balanceOf(bob), 1_000e18);
        vm.prank(bob);
        t.approve(_minter(5), 500e18);
        vm.prank(_minter(5));
        t.transferFrom(bob, _minter(5), 500e18);
        assertEq(t.balanceOf(_minter(5)), MINT_SIZE + 500e18);
    }

    function test_G14_cannotBeRelockedAfterGraduation() public {
        _mintMany(m, 0, MINTS);
        assertTrue(t.unlocked());
        vm.prank(address(m)); // even the mint contract calling unlock again is a no-op
        t.unlock();
        assertTrue(t.unlocked());
        (bool ok,) = address(t).call(abi.encodeWithSignature("lock()"));
        assertFalse(ok);
        (ok,) = address(t).call(abi.encodeWithSignature("setUnlocked(bool)", false));
        assertFalse(ok);
        vm.prank(_minter(0));
        t.transfer(makeAddr("carol"), 1);
    }

    function test_G14_tokenHasNoPermit2Default() public view {
        assertEq(t.allowance(_minter(0), 0x000000000022D473030F116dDEE9F6B43aC78BA3), 0);
    }

    /*──────── G15: no individual receives fees; mint fees go into the pool, the launch fee to the Treasury ────────*/

    function test_G15_mintFeesAreTheBounty_treasuryGetsOnlyTheLaunchFee_creatorGetsNothing() public {
        uint256 creatorTacBefore = tac.balanceOf(creator);
        _mintMany(m, 0, MINTS);
        assertEq(tac.balanceOf(address(treasury)), 20e18, "the Treasury received only the 20 TAC launch fee");
        (, uint256 tacReserve,) = _poolState(m);
        assertEq(tacReserve * 1e10, PRICE * MINTS, "the mint price is in the pool; the fees were the bounty");
        assertEq(tac.balanceOf(creator), creatorTacBefore, "creator earns nothing");
        assertEq(t.balanceOf(creator), 0);
    }

    /// G15 exception: the fixed graduation bounty. Paid exactly once, only on the graduating mint, out of the fees.
    function test_G15_graduationBountyPaidOnceOnlyOnTheGraduatingMint() public {
        assertEq(m.GRADUATION_BOUNTY(), 2.625e18);
        _mintMany(m, 0, MINTS - 1);
        for (uint256 i; i < MINTS - 1; ++i) {
            assertEq(tac.balanceOf(_minter(i)), 0, "no earlier minter got anything back");
        }
        uint256 treasuryBefore = tac.balanceOf(address(treasury));

        vm.recordLogs();
        _mintAs(m, _minter(MINTS - 1));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 bounties;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(m) && logs[i].topics[0] == TacForgeMint.GraduationBountyPaid.selector) {
                ++bounties;
                assertEq(address(uint160(uint256(logs[i].topics[1]))), _minter(MINTS - 1));
            }
        }
        assertEq(bounties, 1, "exactly one bounty");
        assertEq(tac.balanceOf(_minter(MINTS - 1)), 2.625e18, "last minter: paid 0.2525 TAC, got all 2.625 TAC of fees back");
        assertEq(tac.balanceOf(address(treasury)), treasuryBefore, "the Treasury gets nothing at graduation");
        assertEq(tac.balanceOf(address(m)), 0);
    }

    function test_G15_bountyIsExactlyAllTheFees() public view {
        // Every launch collects 1,050 × 0.0025 = 2.625 TAC of fees; the bounty is all of it.
        assertEq(m.FEE() * MINTS, 2.625e18);
        assertEq(m.GRADUATION_BOUNTY(), m.FEE() * MINTS);
        assertEq(m.GRADUATION_BOUNTY() % 1e10, 0, "pool-aligned");
    }

    function test_fixedPriceForEveryLaunch() public {
        (TacForgeMint m2,) = _launch();
        assertEq(m.PRICE(), 0.25e18);
        assertEq(m.FEE(), 0.0025e18);
        assertEq(m2.PRICE() + m2.FEE(), 0.2525e18);
        assertEq(m.PRICE() * MINTS, 262.5e18, "max raise per launch");
        assertEq(m.MINTS(), 1050);
        assertEq(m.MINT_SIZE(), 10_000e18);
        assertEq((m.PRICE() + m.FEE()) % 1e10, 0, "pool-aligned");
    }

    function test_G15_noBountyForAFailedLaunch() public {
        _mintMany(m, 0, MINTS - 1);
        vm.warp(m.DEADLINE() + 1);
        vm.prank(_minter(0));
        t.approve(address(m), MINT_SIZE);
        vm.prank(_minter(0));
        assertEq(m.refund(MINT_SIZE), PRICE + PRICE / 100, "full refund, bounty untouched");
        assertEq(tac.balanceOf(address(treasury)), 20e18);
    }

    function test_G15_feesStayEscrowedUntilGraduation() public {
        _mintMany(m, 0, 100);
        assertEq(tac.balanceOf(address(treasury)), 20e18, "only the launch fee so far");
    }
}
