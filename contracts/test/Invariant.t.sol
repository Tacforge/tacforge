// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {MockTAC, MockPool, MockPublicAmm} from "./mocks/Mocks.sol";
import {Treasury} from "../src/Treasury.sol";

/// Drives one launch through random mints, transfers, refunds, time jumps and (rarely) pool retirement.
contract Handler is Test {
    TacForgeMint public m;
    TacForgeToken public t;
    MockTAC public tac;
    MockPool public pool;
    MockPublicAmm public amm;
    Treasury public treasury;
    address[3] internal privileged; // the Treasury's owner, the creator, the factory
    uint256 public okRetries;
    uint256 public pendingSeen;

    address[8] internal actors;
    mapping(address => uint256) public paidIn;
    mapping(address => uint256) public refundedOut;
    uint256 public totalPaidIn;
    uint256 public totalRefunded;
    uint256 public graduationTransitions;
    uint256 public okMints;
    uint256 public okRefunds;
    bool public lockViolation;
    bool public lastGraduated;

    uint256 public immutable MAX_WARP;

    constructor(
        TacForgeMint m_,
        MockTAC tac_,
        MockPool pool_,
        MockPublicAmm amm_,
        Treasury treasury_,
        address[3] memory privileged_,
        uint256 paidBefore,
        uint256 maxWarp
    ) {
        amm = amm_;
        treasury = treasury_;
        privileged = privileged_;
        MAX_WARP = maxWarp;
        m = m_;
        t = m_.TOKEN();
        tac = tac_;
        pool = pool_;
        for (uint256 i; i < actors.length; ++i) {
            actors[i] = address(uint160(0xBEEF00 + i));
        }
        totalPaidIn = paidBefore;
        lastGraduated = m_.graduated();
    }

    function actor(uint256 seed) public view returns (address) {
        return actors[seed % actors.length];
    }

    function privilegedAt(uint256 i) external view returns (address) {
        return privileged[i];
    }

    /// G16: the AMM may fail (paused, broken) at any time, including at the sell-out.
    function setAmmFailing(uint256 seed) external {
        amm.setFailing(seed % 3 == 0);
    }

    function retryGraduation(uint256 seed) external {
        vm.prank(actor(seed));
        try m.retryGraduation() returns (bool ok) {
            if (ok) ++okRetries;
        } catch {}
        _track();
    }

    /// A privileged address tries everything it can reach, with fuzzed data. It must never receive escrow or reserve.
    function privilegedPoke(uint256 seed, bytes calldata junk, uint256 amount) external {
        address who = privileged[seed % 3];
        vm.startPrank(who);
        (bool ok,) = address(treasury).call(abi.encodeCall(Treasury.withdraw, (address(tac), who, amount)));
        (ok,) = address(treasury).call(abi.encodeCall(Treasury.withdraw, (address(t), who, amount)));
        (ok,) = address(m).call(junk);
        (ok,) = address(t).call(junk);
        (ok,) = address(m).call(abi.encodeCall(TacForgeMint.graduateSelf, ()));
        (ok,) = address(t).call(abi.encodeCall(TacForgeToken.unlock, ()));
        ok;
        vm.stopPrank();
        _track();
    }

    function _track() internal {
        if (m.graduationPending()) ++pendingSeen;
        if (!lastGraduated && m.graduated()) ++graduationTransitions;
        lastGraduated = m.graduated();
    }

    function mint(uint256 seed) external {
        address who = actor(seed);
        uint256 cost = m.PRICE() + m.FEE();
        tac.mint(who, cost);
        vm.prank(who);
        tac.approve(address(m), cost);
        vm.prank(who);
        try m.mint(who) {
            paidIn[who] += cost;
            totalPaidIn += cost;
            ++okMints;
        } catch {
            vm.prank(who);
            tac.transfer(address(0xdead), cost); // keep balances clean on a failed attempt
        }
        _track();
    }

    function refund(uint256 seed, uint256 amount) external {
        address who = actor(seed);
        uint256 bal = t.balanceOf(who);
        if (bal == 0) return;
        amount = bound(amount, 1, bal);
        vm.prank(who);
        t.approve(address(m), amount);
        vm.prank(who);
        try m.refund(amount) returns (uint256 out) {
            refundedOut[who] += out;
            totalRefunded += out;
            ++okRefunds;
        } catch {}
        _track();
    }

    function openRefunds() external {
        try m.openRefunds() {} catch {}
    }

    function transfer(uint256 fromSeed, uint256 toSeed, uint256 amount) external {
        address from = actor(fromSeed);
        address to = actor(toSeed);
        uint256 bal = t.balanceOf(from);
        if (bal == 0 || from == to) return;
        amount = bound(amount, 1, bal);
        bool wasLocked = !t.unlocked();
        vm.prank(from);
        try t.transfer(to, amount) {
            if (wasLocked) lockViolation = true;
        } catch {}
    }

    function transferToPool(uint256 fromSeed, uint256 amount) external {
        address from = actor(fromSeed);
        uint256 bal = t.balanceOf(from);
        if (bal == 0) return;
        amount = bound(amount, 1, bal);
        bool wasLocked = !t.unlocked();
        vm.prank(from);
        try t.transfer(address(pool), amount) {
            if (wasLocked) lockViolation = true;
        } catch {}
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, MAX_WARP));
    }

    function retire(uint256 seed) external {
        if (uint256(keccak256(abi.encode(seed))) % 100 != 0) return; // rare, and not biased by the fuzzer's love of 0
        pool.setSuccessor(address(0x5ECC));
    }
}

/// Invariants: G1 supply, G4 cap and solvency, G5 single graduation, G13 refund bounds, G14 lock, G15 fee routing.
abstract contract InvariantBase is Base {
    Handler internal h;
    TacForgeMint internal m;
    TacForgeToken internal t;

    function _preMints() internal pure virtual returns (uint256);

    function _maxWarp() internal pure virtual returns (uint256);

    function setUp() public override {
        super.setUp();
        (m, t) = _launch();
        uint256 pre = _preMints();
        _mintMany(m, 0, pre);
        h = new Handler(
            m, tac, pool, amm, treasury, [multisig, creator, address(factory)], pre * (PRICE + PRICE / 100), _maxWarp()
        );
        targetContract(address(h));
    }

    /// Reachability record for each run (shown with -vv): did this run mint, graduate, refund?
    function afterInvariant() public view {
        console.log("mints", h.okMints(), "graduated", m.graduated() ? 1 : 0);
        console.log("refunds", h.okRefunds(), "refunding", m.refunding() ? 1 : 0);
        console.log("pending seen", h.pendingSeen(), "successful retries", h.okRetries());
    }

    function invariant_G1_supplyConstant() public view {
        assertEq(t.totalSupply(), 21_000_000e18);
    }

    function invariant_G4_mintCountCapped() public view {
        assertLe(m.minted(), MINTS);
    }

    function invariant_G4_escrowCoversEveryRefund() public view {
        if (m.graduated()) return;
        uint256 outstanding = 21_000_000e18 - t.balanceOf(address(m));
        assertGe(tac.balanceOf(address(m)), m.refundQuote(outstanding));
        assertEq(tac.balanceOf(address(m)), h.totalPaidIn() - h.totalRefunded());
    }

    function invariant_G5_graduationAtMostOnceAndConsistent() public view {
        assertLe(h.graduationTransitions(), 1);
        if (m.graduated()) {
            assertEq(m.minted(), MINTS);
            assertTrue(t.unlocked());
            assertFalse(m.refunding());
            assertEq(tac.balanceOf(address(m)), 0);
            (,,,,,, uint256 totalShares) = pool.pools(m.POOL_ID());
            assertEq(totalShares, m.lpShares() + 1000);
        } else {
            assertFalse(t.unlocked());
        }
    }

    /// G15 (fixed price, fees into the pool): mints and refunds never pay the Treasury; at graduation every TAC paid in,
    /// not the fees (they are the bounty), is in the pool.
    function invariant_G15_treasuryOnlyEverHasTheLaunchFee() public view {
        assertEq(tac.balanceOf(address(treasury)) + tac.balanceOf(multisig), 20e18); // the owner may withdraw it
        if (m.graduated()) {
            (,,, uint256 rA, uint256 rB,,) = pool.pools(m.POOL_ID());
            (uint256 tokenR, uint256 tacR) = m.TOKEN_ASSET_ID() < TAC_ID ? (rA, rB) : (rB, rA);
            assertEq(tokenR, 10_500_000e8);
            assertEq(tacR * 1e10, 262.5e18);
        }
    }

    function invariant_G13_noOneRefundedMoreThanPaid() public view {
        assertLe(h.totalRefunded(), h.totalPaidIn());
        for (uint256 i; i < 8; ++i) {
            address a = h.actor(i);
            assertLe(h.refundedOut(a), h.paidIn(a));
        }
    }

    /// G16: a pending graduation keeps every TAC paid in and the whole reserve in escrow, keeps the token locked, and
    /// no privileged address (Treasury owner, creator, factory) ever holds the launch's TAC or tokens.
    function invariant_G16_graduationFailureNeverTrapsOrLeaksFunds() public view {
        if (m.graduationPending()) {
            assertEq(m.minted(), MINTS);
            assertEq(tac.balanceOf(address(m)), h.totalPaidIn() - h.totalRefunded());
            assertEq(tac.balanceOf(address(m)), MINTS * (PRICE + PRICE / 100), "no refunds and no bounty while pending");
            assertEq(t.balanceOf(address(m)), 10_500_000e18);
            assertFalse(t.unlocked());
        }
        if (m.soldOutAt() != 0) assertEq(m.minted(), MINTS);
        for (uint256 i; i < 3; ++i) {
            address p = h.privilegedAt(i);
            assertEq(t.balanceOf(p), 0, "privileged address holds launch tokens");
            if (p != multisig) assertEq(tac.balanceOf(p), 0, "privileged address holds TAC");
        }
        // The Treasury's owner may withdraw the Treasury's own balance, which is only ever the 20 TAC launch fee.
        assertEq(tac.balanceOf(address(treasury)) + tac.balanceOf(multisig), 20e18, "launch fee only, never escrow");
    }

    function invariant_G14_noTransferWhileLocked() public view {
        assertFalse(h.lockViolation());
    }
}

/// Starts 4 mints short of graduation, so random runs often graduate.
contract InvariantNearGraduation is InvariantBase {
    function _preMints() internal pure override returns (uint256) {
        return MINTS - 4;
    }

    function _maxWarp() internal pure override returns (uint256) {
        return 1 days;
    }
}

/// Starts empty with long time jumps, so random runs mint, pass the deadline and refund.
contract InvariantEarly is InvariantBase {
    function _preMints() internal pure override returns (uint256) {
        return 0;
    }

    function _maxWarp() internal pure override returns (uint256) {
        return 4 days;
    }
}
