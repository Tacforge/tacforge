// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";

/// Fuzzing of the mint math, refund math and the opening price, at the fixed price (0.25 TAC + 1%).
contract MintRefundFuzzTest is Base {
    /// Every mint costs exactly 0.2525 TAC, gives exactly 10,000 tokens, and the escrow holds exactly what was paid.
    function testFuzz_mintMath(uint8 nSeed) public {
        uint256 price = PRICE;
        uint256 n = bound(nSeed, 1, 40);
        (TacForgeMint m, TacForgeToken t) = _launch();
        assertEq(m.PRICE(), 0.25e18, "fixed price");
        assertEq(m.FEE() * 100, price, "fee is exactly 1%");
        assertEq((price + m.FEE()) % 1e10, 0, "aligned");
        for (uint256 i; i < n; ++i) {
            address who = _minter(i);
            uint256 cost = price + price / 100;
            tac.mint(who, cost + 1); // one extra wei must stay with the minter
            vm.prank(who);
            tac.approve(address(m), type(uint256).max);
            vm.prank(who);
            m.mint(who);
            assertEq(tac.balanceOf(who), 1);
            assertEq(t.balanceOf(who), 10_000e18);
        }
        assertEq(m.minted(), n);
        assertEq(tac.balanceOf(address(m)), n * (price + price / 100));
        assertEq(t.balanceOf(address(m)), 21_000_000e18 - n * 10_000e18);
    }

    /// Splitting a refund never pays more than refunding in one go, and no refund pays more than was paid per token.
    function testFuzz_refundQuoteIsSuperadditiveAndBounded(uint256 a, uint256 b) public {
        (TacForgeMint m,) = _launch();
        a = bound(a, 0, 21_000_000e18);
        b = bound(b, 0, 21_000_000e18 - a);
        uint256 perMint = m.PRICE() + m.FEE();
        assertLe(m.refundQuote(a) + m.refundQuote(b), m.refundQuote(a + b));
        assertLe(m.refundQuote(a) * 10_000e18, a * perMint);
        assertEq(m.refundQuote(10_000e18), perMint);
    }

    /// Any number of minters refunding in any pieces: each gets back what they paid, less at most 1 wei per piece of
    /// rounding, and never more. The escrow never runs short and is left with only that dust.
    function testFuzz_refundMath(uint8 nSeed, uint256 cutSeed) public {
        uint256 price = PRICE;
        uint256 n = bound(nSeed, 1, 25);
        (TacForgeMint m, TacForgeToken t) = _launch();
        _mintMany(m, 0, n);
        uint256 perMint = price + price / 100;
        vm.warp(m.DEADLINE() + 1);

        uint256 paidOut;
        for (uint256 i; i < n; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), type(uint256).max);
            uint256 left = 10_000e18;
            uint256 got;
            uint256 pieces;
            while (left != 0) {
                cutSeed = uint256(keccak256(abi.encode(cutSeed, i, pieces)));
                uint256 piece = pieces == 3 ? left : bound(cutSeed, 1, left);
                vm.prank(who);
                uint256 out = m.refund(piece);
                assertEq(out, FixedPointMathLib.mulDiv(piece, perMint, 10_000e18));
                got += out;
                left -= piece;
                ++pieces;
            }
            assertLe(got, perMint, "never more than paid");
            assertGe(got + pieces, perMint, "at most 1 wei lost per piece");
            assertEq(t.balanceOf(who), 0);
            paidOut += got;
        }
        assertEq(paidOut + tac.balanceOf(address(m)), n * perMint, "escrow accounts for every wei");
        assertLe(tac.balanceOf(address(m)), n * 4, "only rounding dust remains");
    }

    /// Whenever within the mint window the launch fills, the last mint founds the pool with every TAC paid (price and
    /// fees) less the 1 TAC bounty, and the Treasury receives nothing from the mints.
    /// forge-config: default.fuzz.runs = 256
    function testFuzz_graduationPutsThePriceInThePoolAndFeesToTheBounty(uint256 elapsedSeed) public {
        (TacForgeMint m,) = _launch();
        uint256 treasuryBefore = tac.balanceOf(address(treasury));
        _mintMany(m, 0, MINTS - 1);
        vm.warp(bound(elapsedSeed, block.timestamp, m.DEADLINE()));
        _mintAs(m, _minter(MINTS - 1));
        assertTrue(m.graduated());
        (uint256 tokenReserve, uint256 tacReserve, uint256 totalShares) = _poolState(m);
        assertEq(tokenReserve, 10_500_000e8);
        assertEq(tacReserve * 1e10, 262.5e18, "1,050 x 0.25 TAC mint price");
        assertEq(tacReserve * 1e10, PRICE * MINTS);
        // Opening price per mint (10,000 tokens) is 262.5 / 1,050 = exactly 0.25 TAC: the mint price.
        assertEq(tacReserve * 10_000e18, PRICE * tokenReserve);
        assertEq(totalShares, m.lpShares() + 1000);
        assertEq(tac.balanceOf(address(treasury)), treasuryBefore, "no mint fee reaches the Treasury");
        assertEq(tac.balanceOf(_minter(MINTS - 1)), 2.625e18, "last payer received the graduation bounty (all mint fees)");
        assertEq(tac.balanceOf(address(m)), 0);
    }
}

/// Fuzzing of the transfer lock (G14) and the pool-deposit lock (G10), before and after graduation.
contract TransferLockFuzzTest is Base {
    TacForgeMint internal openM;
    TacForgeToken internal openT;
    TacForgeMint internal gradM;
    TacForgeToken internal gradT;

    function setUp() public override {
        super.setUp();
        (openM, openT) = _launch();
        _mintMany(openM, 0, 20);
        (gradM, gradT) = _launch();
        _mintMany(gradM, 100, MINTS);
    }

    function testFuzz_lockedBeforeGraduation(uint8 fromSeed, address to, uint256 amount) public {
        address from = _minter(bound(fromSeed, 0, 19));
        amount = bound(amount, 1, 10_000e18);
        vm.assume(to != address(openM) && to != address(0));
        vm.prank(from);
        vm.expectRevert(); // to Tacit's pool: PrivateTransfersLocked…; to anyone else: TokensLocked…
        openT.transfer(to, amount);

        vm.prank(from);
        openT.approve(to, amount);
        vm.prank(to);
        vm.expectRevert();
        openT.transferFrom(from, to, amount);
        assertEq(openT.balanceOf(from), 10_000e18);
    }

    function testFuzz_lockedTransferToPoolUsesTheG10Error(uint8 fromSeed, uint256 amount) public {
        address from = _minter(bound(fromSeed, 0, 19));
        amount = bound(amount, 0, 10_000e18);
        vm.prank(from);
        vm.expectRevert(TacForgeToken.PrivateTransfersLockedUntilGraduation.selector);
        openT.transfer(address(pool), amount);
    }

    function testFuzz_returnToMintAlwaysAllowed(uint8 fromSeed, uint256 amount) public {
        address from = _minter(bound(fromSeed, 0, 19));
        amount = bound(amount, 0, 10_000e18);
        vm.prank(from);
        openT.transfer(address(openM), amount);
        assertEq(openT.balanceOf(from), 10_000e18 - amount);
    }

    function testFuzz_freeAfterGraduation(uint16 fromSeed, address to, uint256 amount) public {
        address from = _minter(100 + bound(fromSeed, 0, MINTS - 1));
        amount = bound(amount, 0, 10_000e18);
        vm.assume(to != address(0) && to != from);
        uint256 before = gradT.balanceOf(to);
        vm.prank(from);
        gradT.transfer(to, amount);
        assertEq(gradT.balanceOf(to), before + amount);
        assertTrue(gradT.unlocked());
    }
}
