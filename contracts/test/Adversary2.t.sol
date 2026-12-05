// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base} from "./Base.t.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {MockPublicAmm} from "./mocks/Mocks.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {EIP1167} from "../src/lib/EIP1167.sol";
import {TestDeploy} from "./TestDeploy.sol";

/// Second adversarial review, updated for r6: fixed 0.25 TAC price, 10,000 tokens x 1,050 mints, all mint fees
/// (2.625 TAC) paid as the graduation bounty, the mint price (262.5 TAC) into the pool, no TREASURY in the mint contract.
/// Diff reviewed: `git diff ec3632e -- contracts/src`.
/// Naming: test_FINDING_* proves a finding, test_BLOCKED_* proves an attack fails, test_CHECK_* verifies an intended property.
contract Adversary2Test is Base {
    uint256 internal constant ALICE_PK = 0xA11CE;
    address internal alice;

    uint256 internal constant EXPECTED_TAC_TO_POOL = 262.5e18; // PRICE x MINTS
    uint256 internal constant COST = 0.2525e18;
    uint256 internal constant BOUNTY = 2.625e18; // FEE x MINTS

    function setUp() public override {
        super.setUp();
        alice = vm.addr(ALICE_PK);
    }

    /*──────────────────── helpers ────────────────────*/

    /// Tacit's own isqrt (TacitPublicAmm.sol:281-290), copied so the founding-share check is compared to the real code.
    function _tacitIsqrt(uint256 x) internal pure returns (uint256 y) {
        unchecked {
            uint256 z = (x + 1) / 2;
            y = x;
            while (z < y) {
                y = z;
                z = (x / z + z) / 2;
            }
        }
    }

    /// Constant-product sale with the 30 bps fee, on 18-decimal amounts (pool reserves are in 1e10 units).
    function _sell(uint256 rIn, uint256 rOut, uint256 amtIn) internal pure returns (uint256) {
        uint256 inWithFee = amtIn * 9970;
        return inWithFee * rOut / (rIn * 10000 + inWithFee);
    }

    function _reserves18(TacForgeMint m) internal view returns (uint256 tok, uint256 tacR) {
        (uint256 t, uint256 c,) = _poolState(m);
        return (t * 1e10, c * 1e10);
    }

    /*──────────────────── 1. pool founding with the new amounts ────────────────────*/

    function test_CHECK_newConstantsAre1e10AlignedAndBountyCovered() public {
        (TacForgeMint m,) = _launch();
        assertEq(m.PRICE(), 0.25e18);
        assertEq(m.FEE(), 0.0025e18);
        assertEq(m.PRICE() % 1e10, 0);
        assertEq(m.FEE() % 1e10, 0);
        assertEq(m.GRADUATION_BOUNTY(), BOUNTY);
        assertEq(m.GRADUATION_BOUNTY() % 1e10, 0);
        assertEq(m.MINT_SIZE() * m.MINTS(), m.RESERVE()); // 50/50 split intact
        uint256 tacToPool = m.PRICE() * MINTS;
        assertEq(tacToPool, EXPECTED_TAC_TO_POOL);
        // Tacit's _toValue reverts with AmountNotAligned unless amount % unitScale == 0 (TacitPublicAmm.sol:256).
        assertEq(tacToPool % 1e10, 0);
        assertEq(m.RESERVE() % 1e10, 0);
        // Both fit Tacit's uint64 value range.
        assertLt(tacToPool / 1e10, type(uint64).max);
        assertLt(m.RESERVE() / 1e10, type(uint64).max);
        assertEq(m.FEE() * MINTS, m.GRADUATION_BOUNTY()); // the bounty is exactly all the fees: no slack, no shortfall
        // The pool opens at exactly the mint price: tacToPool / RESERVE == PRICE / MINT_SIZE.
        assertEq(tacToPool * m.MINT_SIZE(), m.PRICE() * m.RESERVE());
    }

    /// The `expected` founding-share value equals Tacit's isqrt on 8-decimal values, minus MINIMUM_LIQUIDITY, exactly.
    function test_CHECK_expectedSharesMatchTacitIsqrtExactly() public {
        (TacForgeMint m,) = _launch();
        uint256 ours = FixedPointMathLib.sqrt(m.RESERVE() * EXPECTED_TAC_TO_POOL) / 1e10 - 1000;
        uint256 tacit = _tacitIsqrt((m.RESERVE() / 1e10) * (EXPECTED_TAC_TO_POOL / 1e10)) - 1000;
        assertEq(ours, tacit);
        assertEq(tacit, 5.25e12 - 1000); // 1.05e15 x 2.625e10 is a perfect square, no rounding at all
        assertLt(tacit + 1000, type(uint64).max);

        _mintMany(m, 0, MINTS);
        assertTrue(m.graduated());
        assertEq(m.lpShares(), tacit);
        (uint256 tok, uint256 tacR, uint256 total) = _poolState(m);
        assertEq(tok, 1_050_000_000_000_000); // 10.5M tokens in 8-decimal units
        assertEq(tacR, 26_250_000_000); // 262.5 TAC in 8-decimal units
        assertEq(total, tacit + 1000);
        // Every TAC accounted for: nothing left in the mint contract.
        assertEq(tac.balanceOf(address(m)), 0);
        assertEq(tac.balanceOf(address(treasury)), factory.LAUNCH_FEE()); // only the launch fee
    }

    /// Fuzz: whatever the founding split, ours == Tacit's for any aligned amounts in range (not just today's constants).
    function testFuzz_CHECK_sqrtEquivalence(uint64 vTok, uint64 vTac) public pure {
        vm.assume(vTok > 0 && vTac > 0);
        uint256 ours = FixedPointMathLib.sqrt(uint256(vTok) * 1e10 * uint256(vTac) * 1e10) / 1e10;
        assertEq(ours, FixedPointMathLib.sqrt(uint256(vTok) * uint256(vTac)));
    }

    /// TAC donated to the launch before graduation can't move the opening price: tacToPool comes from constants.
    /// The donation is stranded in the mint contract forever (no sweep).
    function test_FINDING_I1_tacDonationIsStrandedButCannotMovePrice() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, 100);
        tac.mint(address(this), 1000e18);
        tac.transfer(address(m), 1000e18);
        _mintMany(m, 100, MINTS - 100);
        assertTrue(m.graduated());
        (, uint256 tacR,) = _poolState(m);
        assertEq(tacR * 1e10, EXPECTED_TAC_TO_POOL);
        assertEq(tac.balanceOf(address(m)), 1000e18, "donation stranded");
    }

    /// Same for tokens returned to the mint contract (allowed by G14): the pool still gets exactly RESERVE.
    function test_BLOCKED_tokenDonationCannotMovePrice() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, 10);
        vm.prank(_minter(0));
        t.transfer(address(m), MINT_SIZE);
        _mintMany(m, 10, MINTS - 10);
        (uint256 tok, uint256 tacR,) = _poolState(m);
        assertEq(tok * 1e10, m.RESERVE());
        assertEq(tacR * 1e10, EXPECTED_TAC_TO_POOL);
        assertEq(t.balanceOf(address(m)), MINT_SIZE, "returned tokens stranded");
    }

    /// Anyone can pre-create the (empty) pair. Graduation still founds it at the intended price.
    function test_BLOCKED_preCreatedEmptyPairDoesNotBlockGraduation() public {
        (TacForgeMint m,) = _launch();
        pool.createPair(m.TOKEN_ASSET_ID(), TAC_ID, 30, 0, bytes32(0), 0);
        _mintMany(m, 0, MINTS);
        assertTrue(m.graduated());
        (uint256 tok, uint256 tacR,) = _poolState(m);
        assertEq(tok * 1e10, m.RESERVE());
        assertEq(tacR * 1e10, EXPECTED_TAC_TO_POOL);
    }

    /// Pre-existing, not introduced by this diff: `expected` is passed as `minSharesOut`, which Tacit checks as a MINIMUM
    /// (`sharesMinted < minSharesOut`), not an equality (r6 corrected the code comment to say so). A pool pre-seeded with a large totalShares (only possible if G10 were bypassed, which forceSeed
    /// simulates) mints MORE shares than expected and graduation succeeds into a non-empty pool.
    function test_FINDING_I2_minSharesOutIsAMinimumNotEquality() public {
        (TacForgeMint m,) = _launch();
        (bytes32 lo, bytes32 hi) = m.TOKEN_ASSET_ID() < TAC_ID ? (m.TOKEN_ASSET_ID(), TAC_ID) : (TAC_ID, m.TOKEN_ASSET_ID());
        // Tiny reserves, huge share supply: the in-ratio formula mints far more than the founding count.
        pool.forceSeed(m.POOL_ID(), lo, hi, 30, 1, 1, 1e30);
        _mintMany(m, 0, MINTS);
        assertTrue(m.graduated(), "graduation did not revert on a non-empty pool");
        uint256 expected = FixedPointMathLib.sqrt(m.RESERVE() * EXPECTED_TAC_TO_POOL) / 1e10 - 1000;
        assertGt(m.lpShares(), expected);
    }

    /// Control for I2: a pre-seeded pool with an ordinary share supply makes graduation revert, and the launch then
    /// refunds in full after the deadline (G13).
    function test_BLOCKED_preSeededPoolMakesGraduationPendingAndRefundsStaySolvent() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        (bytes32 lo, bytes32 hi) = m.TOKEN_ASSET_ID() < TAC_ID ? (m.TOKEN_ASSET_ID(), TAC_ID) : (TAC_ID, m.TOKEN_ASSET_ID());
        pool.forceSeed(m.POOL_ID(), lo, hi, 30, 1e15, 1e15, 1e15);
        _mintMany(m, 0, MINTS - 1);
        address last = _minter(MINTS - 1);
        tac.mint(last, COST);
        vm.prank(last);
        tac.approve(address(m), COST);
        vm.prank(last);
        m.mint(last); // G16: graduation fails (SlippageExceeded) but the mint stands; the launch is pending
        assertTrue(m.graduationPending());
        assertEq(tac.balanceOf(address(m)), COST * MINTS);

        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1);
        for (uint256 i; i < MINTS; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            m.refund(MINT_SIZE);
            assertEq(tac.balanceOf(who), COST);
        }
        assertEq(tac.balanceOf(address(m)), 0);
    }

    /*──────────────────── 2. solvency and rounding ────────────────────*/

    function test_CHECK_refundQuoteExactPerMint() public {
        (TacForgeMint m,) = _launch();
        assertEq(m.refundQuote(MINT_SIZE), COST);
        assertEq(m.refundQuote(1), 0); // dust rounds down, in the escrow's favour
        assertEq(m.refundQuote(MINT_SIZE * (MINTS - 1)), COST * (MINTS - 1));
        assertEq(m.refundQuote(MINT_SIZE / 2), COST / 2); // half a mint: 0.12625 TAC, exact
    }

    /// Fuzz: k mints, every holder refunds in two random pieces. Every refund succeeds and the residue is < 2 wei per holder.
    function testFuzz_BLOCKED_refundSplitsNeverInsolvent(uint16 kRaw, uint256 seed) public {
        uint256 k = bound(kRaw, 1, 40);
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, k);
        vm.warp(m.DEADLINE() + 1);
        uint256 paidOut;
        for (uint256 i; i < k; ++i) {
            address who = _minter(i);
            uint256 a = bound(uint256(keccak256(abi.encode(seed, i))), 1, MINT_SIZE - 1);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            paidOut += m.refund(a);
            vm.prank(who);
            paidOut += m.refund(MINT_SIZE - a);
        }
        assertLe(paidOut, COST * k);
        assertLe(COST * k - paidOut, 2 * k);
        assertEq(tac.balanceOf(address(m)), COST * k - paidOut);
    }

    /// Refund mode via pool retirement with 1,049 mints in: the full 0.2525 TAC comes back to everyone, nothing short.
    function test_BLOCKED_retirementAtLastMinusOneRefundsEveryoneInFull() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, MINTS - 1);
        pool.setSuccessor(address(0xBEEF));
        for (uint256 i; i < MINTS - 1; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            assertEq(m.refund(MINT_SIZE), COST);
        }
        assertEq(tac.balanceOf(address(m)), 0);
    }

    /*──────────────────── 3. economics at the low price ────────────────────*/

    /// The 1,050th mint costs 0.2525 TAC and receives the 2.625 TAC bounty: +2.3725 TAC before gas. Selling its 10,000
    /// tokens into the fresh pool adds ~0.249 TAC, so being last is worth ~2.62 TAC net of the mint price, about 10x
    /// what every other minter pays. Before r5 the minimum price was 1 TAC, so the last mint was never net-positive.
    function test_FINDING_L1_lastMintIsNetProfitableRace() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, MINTS - 1);
        address sniper = makeAddr("sniper");
        tac.mint(sniper, COST);
        vm.prank(sniper);
        tac.approve(address(m), COST);
        vm.prank(sniper);
        m.mint(sniper);
        assertEq(tac.balanceOf(sniper), BOUNTY, "sniper holds the bounty");
        assertEq(t.balanceOf(sniper), MINT_SIZE);
        int256 netTac = int256(BOUNTY) - int256(COST);
        assertEq(netTac, 2.3725e18);

        (uint256 rTok, uint256 rTac) = _reserves18(m);
        uint256 saleOut = _sell(rTok, rTac, MINT_SIZE);
        emit log_named_decimal_uint("sale of 10,000 tokens (TAC)", saleOut, 18);
        emit log_named_decimal_uint("sniper total profit (TAC, before gas)", BOUNTY + saleOut - COST, 18);
        assertGt(BOUNTY + saleOut - COST, 2.6e18);
    }

    /// Sniping the last mint: a bot front-runs the honest 1,050th mint. The honest transaction reverts as a whole
    /// (AlreadyGraduated), so the victim loses only gas, never TAC, and can still buy from the pool at the mint price.
    function test_FINDING_L1_snipedLastMinterLosesOnlyGas() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, MINTS - 1);
        address victim = makeAddr("victim");
        tac.mint(victim, COST);
        vm.prank(victim);
        tac.approve(address(m), COST);
        _mintAs(m, makeAddr("bot")); // lands first
        assertEq(tac.balanceOf(makeAddr("bot")), BOUNTY);
        vm.prank(victim);
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.mint(victim);
        assertEq(tac.balanceOf(victim), COST);
        assertEq(t.balanceOf(victim), 0);
    }

    /// A relayer holding a signed MintAuth when 1,049 mints are in can mint the last one itself and take the bounty; the
    /// user's signed mint then reverts (nonce not consumed, nothing paid). Same as sniping: gas only, no TAC lost.
    function test_FINDING_L1_relayerCanTakeLastMintAheadOfSignedUser() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, MINTS - 1);
        tac.mint(alice, COST);
        vm.prank(alice);
        tac.approve(address(m), COST);
        TacForgeMint.MintAuth memory a = TacForgeMint.MintAuth(alice, alice, 0, 9, block.timestamp + 900);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ALICE_PK, m.mintDigest(a));
        _mintAs(m, relayer);
        assertEq(tac.balanceOf(relayer), BOUNTY);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.AlreadyGraduated.selector);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0, _noPermit());
        assertEq(tac.balanceOf(alice), COST);
        assertFalse(m.nonceUsed(alice, 9));
    }

    /// Exact accounting at the edge: after 1,049 mints the escrow holds 1,049 x 0.2525 TAC; the last mint brings it to
    /// 265.125 = 262.5 (pool) + 2.625 (bounty), and graduation leaves exactly 0. Logs mock-level gas for a normal vs the
    /// graduating mint (the real Tacit AMM costs more; see the fork tests).
    function test_CHECK_escrowExactAtGraduationAndGas() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, MINTS - 2);
        address a1 = makeAddr("a1");
        address a2 = makeAddr("a2");
        tac.mint(a1, COST);
        tac.mint(a2, COST);
        vm.prank(a1);
        tac.approve(address(m), COST);
        vm.prank(a2);
        tac.approve(address(m), COST);
        vm.prank(a1);
        uint256 g0 = gasleft();
        m.mint(a1);
        uint256 gNormal = g0 - gasleft();
        assertEq(tac.balanceOf(address(m)), COST * (MINTS - 1));
        vm.prank(a2);
        g0 = gasleft();
        m.mint(a2);
        uint256 gLast = g0 - gasleft();
        assertEq(COST * MINTS, EXPECTED_TAC_TO_POOL + BOUNTY);
        assertEq(tac.balanceOf(address(m)), 0);
        assertTrue(m.graduated());
        emit log_named_uint("mock gas, normal mint", gNormal);
        emit log_named_uint("mock gas, graduating mint", gLast);
    }

    /// A regular minter selling right after graduation loses (pool price 2.5e-5 < cost 2.525e-5 TAC/token, plus 30 bps).
    function test_BLOCKED_mintAndDumpIsUnprofitableForNonLastMinter() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, MINTS);
        (uint256 rTok, uint256 rTac) = _reserves18(m);
        uint256 out = _sell(rTok, rTac, MINT_SIZE);
        assertLt(out, COST);
        emit log_named_decimal_uint("loss per mint when dumping first (TAC)", COST - out, 18);
    }

    /// A whale that buys every mint (one tx each) and dumps everything into the fee-enriched pool loses about half.
    function test_BLOCKED_whaleBuyAllAndDumpLoses() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, MINTS);
        uint256 spent = COST * MINTS - BOUNTY; // bounty back
        (uint256 rTok, uint256 rTac) = _reserves18(m);
        uint256 out = _sell(rTok, rTac, MINT_SIZE * MINTS);
        assertLt(out, spent / 2 + BOUNTY);
        emit log_named_decimal_uint("whale spent", spent, 18);
        emit log_named_decimal_uint("whale dump proceeds", out, 18);
    }

    /// Gasless 1,050th mint: the relayer collects the bounty (2.625 TAC) on top of its fee; the signer pays only cost + fee.
    function test_CHECK_relayerOnLastSignedMintKeepsBounty() public {
        (TacForgeMint m,) = _launch();
        _mintMany(m, 0, MINTS - 1);
        tac.mint(alice, COST + 0.01e18);
        vm.prank(alice);
        tac.approve(address(m), COST + 0.01e18);
        TacForgeMint.MintAuth memory a = TacForgeMint.MintAuth(alice, alice, 0.01e18, 7, block.timestamp + 900);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ALICE_PK, m.mintDigest(a));
        vm.prank(relayer);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0.01e18, _noPermit());
        assertEq(tac.balanceOf(relayer), BOUNTY + 0.01e18);
        assertEq(tac.balanceOf(alice), 0);
        assertTrue(m.graduated());
    }

    /*──────────────────── 4. EIP-712 typehash change ────────────────────*/

    function _la(uint256 nonce) internal view returns (TacForgeFactory.LaunchAuth memory) {
        return TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: 1e18, nonce: nonce, deadline: block.timestamp + 900});
    }

    function _fundCreator() internal {
        tac.mint(alice, 21e18);
        vm.prank(alice);
        tac.approve(address(factory), 21e18);
    }

    function test_CHECK_typehashesMatchIndependentStrings() public view {
        assertEq(factory.LAUNCH_PARAMS_TYPEHASH(), keccak256("LaunchParams(string name,string symbol,string metadataURI)"));
        assertEq(
            factory.LAUNCH_AUTH_TYPEHASH(),
            keccak256(
                "LaunchAuth(address creator,LaunchParams params,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)"
                "LaunchParams(string name,string symbol,string metadataURI)"
            )
        );
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la = _la(1);
        bytes32 ph = keccak256(
            abi.encode(
                keccak256("LaunchParams(string name,string symbol,string metadataURI)"),
                keccak256(bytes(p.name)),
                keccak256(bytes(p.symbol)),
                keccak256(bytes(p.metadataURI))
            )
        );
        bytes32 sh = keccak256(abi.encode(factory.LAUNCH_AUTH_TYPEHASH(), la.creator, ph, la.maxRelayerFee, la.nonce, la.deadline));
        assertEq(factory.launchDigest(p, la), _eip712Digest(address(factory), sh));
    }

    /// A signature made under the OLD typehash (with `price`) is rejected by the new factory.
    function test_BLOCKED_oldTypehashSignatureRejected() public {
        _fundCreator();
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la = _la(1);
        bytes32 oldParams = keccak256("LaunchParams(string name,string symbol,string metadataURI,uint256 price)");
        bytes32 oldAuth = keccak256(
            "LaunchAuth(address creator,LaunchParams params,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)"
            "LaunchParams(string name,string symbol,string metadataURI,uint256 price)"
        );
        bytes32 ph = keccak256(
            abi.encode(oldParams, keccak256(bytes(p.name)), keccak256(bytes(p.symbol)), keccak256(bytes(p.metadataURI)), 1e18)
        );
        bytes32 sh = keccak256(abi.encode(oldAuth, la.creator, ph, la.maxRelayerFee, la.nonce, la.deadline));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ALICE_PK, _eip712Digest(address(factory), sh));
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(p, la, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    /// A valid new signature can't be used for different params, on another factory, or twice.
    function test_BLOCKED_launchSigParamSwapCrossFactoryAndReplay() public {
        _fundCreator();
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la = _la(5);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ALICE_PK, factory.launchDigest(p, la));
        bytes memory sig = abi.encodePacked(r, s, v);

        TacForgeFactory.LaunchParams memory p2 = TacForgeFactory.LaunchParams({name: "Other", symbol: "OTH", metadataURI: "ipfs://meta"});
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(p2, la, sig, 0, _noPermit());

        TacForgeFactory f2 = TestDeploy.factory(address(treasury), address(tac), TAC_ID, address(pool), address(amm));
        vm.prank(alice);
        tac.approve(address(f2), 21e18);
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        f2.createLaunchBySig(p, la, sig, 0, _noPermit());

        vm.prank(relayer);
        factory.createLaunchBySig(p, la, sig, 0, _noPermit());
        assertEq(factory.launchCount(), 1);
        assertEq(tac.balanceOf(address(treasury)), 20e18);

        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.NonceUsed.selector);
        factory.createLaunchBySig(p, la, sig, 0, _noPermit());
    }

    /*──────────────────── 5. constructor and treasury removal ────────────────────*/

    /// r10: a clone of the implementation made outside the factory can't be initialised (only the factory may), so it
    /// never gets a token or a deadline: it can't take a mint, and it isn't `isLaunch`, which the site checks.
    function test_CHECK_cloneOutsideFactoryIsUselessAndIsNotALaunch() public {
        TacForgeMint rogue = TacForgeMint(EIP1167.clone(factory.MINT_IMPLEMENTATION()));
        assertEq(rogue.PRICE(), 0.25e18);
        assertEq(rogue.FEE(), 0.0025e18);
        assertFalse(rogue.initialized());
        (, TacForgeToken t) = _launch();
        vm.expectRevert(TacForgeMint.OnlyFactory.selector);
        rogue.initialize(t, address(0), "");
        assertFalse(factory.isLaunch(address(rogue)));
        tac.mint(address(this), 1e18);
        tac.approve(address(rogue), 1e18);
        vm.expectRevert(TacForgeMint.MintClosed.selector); // no deadline was ever set
        rogue.mint(address(this));
    }

    /// No TacForge mint path transfers TAC to the Treasury any more; across a full graduation the Treasury gains only
    /// the 20 TAC launch fee and the creator gains nothing.
    function test_CHECK_treasuryGetsOnlyLaunchFee() public {
        (TacForgeMint m,) = _launch();
        uint256 creatorBefore = tac.balanceOf(creator);
        _mintMany(m, 0, MINTS);
        assertEq(tac.balanceOf(address(treasury)), 20e18);
        assertEq(tac.balanceOf(creator), creatorBefore);
    }
}
