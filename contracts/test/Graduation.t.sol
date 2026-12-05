// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";

/// G16: graduation failure can never trap funds. If pool creation reverts at the sell-out, the last mint still
/// succeeds and the launch is pending; anyone can retry; after GRADUATION_RETRY_WINDOW, every minter refunds in full.
contract GraduationTest is Base {
    TacForgeMint internal m;
    TacForgeToken internal t;
    uint256 internal constant COST = 0.2525e18;

    function setUp() public override {
        super.setUp();
        (m, t) = _launch();
    }

    function _sellOutWithAmmFailing() internal {
        amm.setFailing(true);
        _mintMany(m, 0, MINTS);
    }

    function test_G16_ammFailureMakesTheLastMintPending_notRevert() public {
        _mintMany(m, 0, MINTS - 1);
        amm.setFailing(true);
        address last = _minter(MINTS - 1);
        tac.mint(last, COST);
        vm.prank(last);
        tac.approve(address(m), COST);
        vm.recordLogs();
        vm.prank(last);
        m.mint(last); // does not revert
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sawPending;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(m) && logs[i].topics[0] == TacForgeMint.GraduationPending.selector) sawPending = true;
            assertTrue(logs[i].topics[0] != TacForgeMint.GraduationBountyPaid.selector, "no bounty on failure");
        }
        assertTrue(sawPending, "GraduationPending emitted");
        assertEq(m.minted(), MINTS);
        assertEq(m.soldOutAt(), block.timestamp);
        assertTrue(m.graduationPending());
        assertFalse(m.graduated());
        assertFalse(t.unlocked(), "the token stays locked");
        assertEq(m.lpShares(), 0);
        assertEq(tac.balanceOf(last), 0, "the failed attempt pays no bounty");
        assertEq(tac.balanceOf(address(m)), COST * MINTS, "all TAC still escrowed");
        assertEq(t.balanceOf(address(m)), 10_500_000e18, "reserve still held");
        assertEq(tac.allowance(address(m), address(amm)), 0, "approvals rolled back");
        assertEq(t.allowance(address(m), address(amm)), 0, "approvals rolled back");
        assertFalse(m.refundable(), "refunds don't open while a retry is possible");
        // nothing more can be minted
        address late = makeAddr("late");
        tac.mint(late, COST);
        vm.prank(late);
        tac.approve(address(m), COST);
        vm.prank(late);
        vm.expectRevert(TacForgeMint.SoldOut.selector);
        m.mint(late); // G4 holds while pending: never a 1,051st mint
    }

    function test_G16_retrySucceedsAndPaysTheBountyToTheRetrier() public {
        _sellOutWithAmmFailing();
        address lastMinter = _minter(MINTS - 1);
        vm.warp(block.timestamp + 3 days);
        // a retry while the AMM still fails changes nothing
        address anyone = makeAddr("anyone");
        vm.prank(anyone);
        assertFalse(m.retryGraduation());
        assertTrue(m.graduationPending());
        assertEq(tac.balanceOf(anyone), 0);

        amm.setFailing(false);
        address retrier = makeAddr("retrier");
        vm.prank(retrier);
        assertTrue(m.retryGraduation());
        assertTrue(m.graduated());
        assertFalse(m.graduationPending());
        assertTrue(t.unlocked());
        assertEq(m.lpShares(), 5_250_000_000_000 - 1000);
        (uint256 tokenR, uint256 tacR, uint256 total) = _poolState(m);
        assertEq(tokenR, 10_500_000e8);
        assertEq(tacR, 262.5e8, "exactly the mint price");
        assertEq(total, m.lpShares() + 1000);
        assertEq(tac.balanceOf(retrier), m.GRADUATION_BOUNTY(), "bounty to whoever paid for the successful graduation");
        assertEq(tac.balanceOf(lastMinter), 0, "not to the last minter, whose attempt failed");
        assertEq(tac.balanceOf(anyone), 0, "not to a failed retrier");
        assertEq(tac.balanceOf(address(m)), 0);
        assertEq(tac.balanceOf(address(treasury)), 20e18, "Treasury: launch fee only");
        vm.expectRevert(TacForgeMint.GraduationNotPending.selector);
        m.retryGraduation();
    }

    function test_G16_failureForTheWholeWindowRefundsEveryMinterInFull() public {
        _sellOutWithAmmFailing();
        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW());
        assertFalse(m.refundable(), "still inside the window");
        vm.expectRevert(TacForgeMint.NotFailed.selector);
        m.openRefunds();

        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1);
        assertTrue(m.refundable());
        vm.expectRevert(TacForgeMint.GraduationNotPending.selector);
        m.retryGraduation(); // the window is over: refunds, not graduation
        vm.expectEmit(address(m));
        emit TacForgeMint.RefundsOpened(false, false, true);
        m.openRefunds();
        for (uint256 i; i < MINTS; ++i) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            assertEq(m.refund(MINT_SIZE), COST, "full price and fee back");
            assertEq(tac.balanceOf(who), COST);
        }
        assertEq(tac.balanceOf(address(m)), 0, "escrow paid out exactly");
        assertFalse(m.graduationPending());
        amm.setFailing(false);
        vm.expectRevert(TacForgeMint.GraduationNotPending.selector);
        m.retryGraduation(); // never after refunds open
    }

    function test_G16_refundOpensAutomaticallyFromTheRefundCall() public {
        _sellOutWithAmmFailing();
        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1);
        address who = _minter(7);
        vm.prank(who);
        t.approve(address(m), MINT_SIZE);
        vm.prank(who);
        assertEq(m.refund(MINT_SIZE), COST); // same refund path as a launch that doesn't mint out
        assertTrue(m.refunding());
    }

    function test_G16_deadlinePassingDuringPendingDoesNotCutTheRetryWindowShort() public {
        _mintMany(m, 0, MINTS - 1);
        vm.warp(m.DEADLINE() - 1);
        amm.setFailing(true);
        _mintAs(m, _minter(MINTS - 1));
        assertTrue(m.graduationPending());
        vm.warp(m.DEADLINE() + 1 days);
        assertFalse(m.refundable(), "sold out in time: the retry window, not the deadline, applies");
        amm.setFailing(false);
        m.retryGraduation();
        assertTrue(m.graduated());
    }

    function test_G16_poolRetiredWhilePendingOpensRefundsAtOnce() public {
        _sellOutWithAmmFailing();
        pool.setSuccessor(makeAddr("successor"));
        assertTrue(m.refundable());
        m.openRefunds();
        address who = _minter(0);
        vm.prank(who);
        t.approve(address(m), MINT_SIZE);
        vm.prank(who);
        assertEq(m.refund(MINT_SIZE), COST);
    }

    function test_G16_aCallerCannotForcePendingByStarvingGas() public {
        _mintMany(m, 0, MINTS - 1);
        address last = _minter(MINTS - 1);
        tac.mint(last, COST);
        vm.prank(last);
        tac.approve(address(m), COST);
        vm.prank(last);
        vm.expectRevert(TacForgeMint.NotEnoughGasForGraduation.selector);
        m.mint{gas: 600_000}(last);
        assertEq(m.minted(), MINTS - 1, "the whole mint reverted; nothing pending");
        vm.prank(last);
        m.mint(last);
        assertTrue(m.graduated(), "with enough gas it graduates");
    }

    function test_G16_graduateSelfIsOnlyCallableByTheLaunchItself() public {
        _sellOutWithAmmFailing();
        amm.setFailing(false);
        for (uint256 i; i < 4; ++i) {
            address caller = [creator, multisig, address(factory), makeAddr("attacker")][i];
            vm.prank(caller);
            vm.expectRevert(TacForgeMint.OnlySelf.selector);
            m.graduateSelf();
        }
        assertTrue(m.graduationPending());
    }

    function test_G16_retryIsOnlyForPendingLaunches() public {
        vm.expectRevert(TacForgeMint.GraduationNotPending.selector);
        m.retryGraduation(); // not sold out
        _mintMany(m, 0, MINTS);
        vm.expectRevert(TacForgeMint.GraduationNotPending.selector);
        m.retryGraduation(); // graduated normally
    }

    /// G16 / G7: no owner, Treasury, creator, factory or stranger can move escrowed TAC or reserved tokens, in any state.
    /// Every external function of the launch, the factory and the Treasury is called with fuzzed arguments by each of
    /// them; afterwards none of them holds any of the launch's TAC or tokens.
    function testFuzz_G16_noPrivilegedAddressCanMoveEscrowOrReserve(uint8 state, bytes calldata junk, uint256 amount)
        public
    {
        state = uint8(bound(state, 0, 3));
        if (state == 1) {
            _mintMany(m, 0, 100);
        } else if (state == 2) {
            _sellOutWithAmmFailing(); // pending
        } else if (state == 3) {
            _sellOutWithAmmFailing();
            vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1); // refundable
        }
        uint256 escrow = tac.balanceOf(address(m));
        uint256 reserve = t.balanceOf(address(m));
        address attacker = makeAddr("attacker");
        address[5] memory who = [multisig, creator, address(factory), attacker, address(treasury)];
        for (uint256 i; i < who.length; ++i) {
            vm.startPrank(who[i]);
            // the Treasury owner can only withdraw the Treasury's own balance
            (bool ok,) = address(treasury).call(abi.encodeCall(treasury.withdraw, (address(tac), who[i], amount)));
            ok;
            (ok,) = address(treasury).call(abi.encodeCall(treasury.withdraw, (address(t), who[i], amount)));
            // raw calls with fuzzed data into the launch, its token and the factory
            (ok,) = address(m).call(junk);
            (ok,) = address(t).call(junk);
            (ok,) = address(factory).call(junk);
            (ok,) = address(m).call(abi.encodeCall(m.openRefunds, ()));
            (ok,) = address(m).call(abi.encodeCall(m.graduateSelf, ()));
            (ok,) = address(t).call(abi.encodeCall(t.unlock, ()));
            (ok,) = address(t).call(abi.encodeCall(t.transferFrom, (address(m), who[i], amount)));
            vm.stopPrank();
        }
        assertEq(tac.balanceOf(address(m)), escrow, "escrowed TAC unchanged");
        assertEq(t.balanceOf(address(m)), reserve, "reserved tokens unchanged");
        for (uint256 i; i < who.length; ++i) {
            assertEq(t.balanceOf(who[i]), 0, "no tokens reached a privileged address");
        }
        assertLe(tac.balanceOf(attacker), 0);
        assertLe(tac.balanceOf(address(treasury)), 20e18);
        assertFalse(t.unlocked());
    }

    /// Fuzz: whatever happens after a failed sell-out (when, whether the AMM recovers), the launch ends either
    /// graduated (bounty to the successful retrier, nothing left behind) or refunded with every minter paid in full.
    function testFuzz_G16_pendingAlwaysResolvesWithoutTrappingFunds(uint256 retryAfter, bool ammRecovers) public {
        _sellOutWithAmmFailing();
        retryAfter = bound(retryAfter, 0, 30 days);
        vm.warp(m.soldOutAt() + retryAfter);
        if (ammRecovers) amm.setFailing(false);
        address retrier = makeAddr("retrier");
        vm.prank(retrier);
        try m.retryGraduation() returns (bool ok) {
            assertEq(ok, ammRecovers);
        } catch {
            assertGt(retryAfter, m.GRADUATION_RETRY_WINDOW(), "a retry only reverts once the window is over");
        }
        if (m.graduated()) {
            assertEq(tac.balanceOf(retrier), m.GRADUATION_BOUNTY());
            assertEq(tac.balanceOf(address(m)), 0);
            return;
        }
        vm.warp(m.soldOutAt() + m.GRADUATION_RETRY_WINDOW() + 1);
        for (uint256 i; i < MINTS; i += 37) {
            address who = _minter(i);
            vm.prank(who);
            t.approve(address(m), MINT_SIZE);
            vm.prank(who);
            assertEq(m.refund(MINT_SIZE), COST);
        }
        assertEq(tac.balanceOf(retrier), 0, "no bounty without a successful graduation");
    }
}
