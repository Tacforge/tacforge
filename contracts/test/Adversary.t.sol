// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";
import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeActivator} from "../src/TacForgeActivator.sol";
import {IConfidentialRouter} from "../src/interfaces/ITacit.sol";
import {MockRouter} from "./mocks/Mocks.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";

/// Adversarial review of the gasless paths (docs/SECURITY.md §5). Written by an independent reviewer; tests for
/// findings that were fixed are rewritten as `test_FIXED_*` and assert the fixed behaviour.

/// A router whose activateExit is fully attacker-controlled: runs an arbitrary list of raw calls as itself.
contract HostileRouter {
    struct Raw {
        address target;
        bytes data;
    }

    Raw[] internal script;

    function setScript(Raw[] memory s) external {
        delete script;
        for (uint256 i; i < s.length; ++i) script.push(s[i]);
    }

    function escrowAddressFor(IConfidentialRouter.ExitRecipe calldata) external view returns (address) {
        return address(this);
    }

    function activateExit(IConfidentialRouter.ExitRecipe calldata) external {
        for (uint256 i; i < script.length; ++i) {
            (bool ok, bytes memory ret) = script[i].target.call(script[i].data);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
    }
}

/// A "smart wallet" whose ERC-1271 accepts anything (models a buggy / permissive wallet or 7702 delegate).
contract PermissiveWallet {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0x1626ba7e;
    }
}

/// An EIP-7702 style delegate that implements no ERC-1271 at all.
contract Plain7702Delegate {
    function ping() external pure returns (uint256) {
        return 1;
    }
}

contract AdversaryTest is Base {
    using SafeTransferLib for address;

    TacForgeMint internal m;
    TacForgeToken internal t;
    TacForgeMint internal m2;

    uint256 internal alicePk = 0xA11CE;
    address internal alice;
    address internal mallory = makeAddr("mallory");

    uint256 internal constant SECP_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    function setUp() public override {
        super.setUp();
        alice = vm.addr(alicePk);
        (m, t) = _launch();
        (m2,) = _launch();
    }

    /*──────────────────────────── helpers ────────────────────────────*/

    function _cost() internal pure returns (uint256) {
        return PRICE + PRICE / 100;
    }

    function _mintAuthFor(TacForgeMint mm, address to, uint256 maxFee, uint256 nonce, uint256 deadline)
        internal
        view
        returns (TacForgeMint.MintAuth memory a, bytes memory sig)
    {
        a = TacForgeMint.MintAuth({payer: alice, to: to, maxRelayerFee: maxFee, nonce: nonce, deadline: deadline});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, mm.mintDigest(a));
        sig = abi.encodePacked(r, s, v);
    }

    function _fundAndApprove(address who, address spender, uint256 amt) internal {
        tac.mint(who, amt);
        vm.prank(who);
        tac.approve(spender, amt);
    }

    /*══════════════════════ 1. Replay ══════════════════════*/

    function test_BLOCKED_replayAcrossLaunches() public {
        _fundAndApprove(alice, address(m2), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp + 1 hours);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m2.mintBySig(a, sig, 0, _noPermit());
    }

    function test_BLOCKED_replayAcrossChains() public {
        _fundAndApprove(alice, address(m), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp + 1 hours);
        vm.chainId(block.chainid + 1); // same contract address, different chain (e.g. a fork)
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, sig, 0, _noPermit());
    }

    function test_BLOCKED_replayMintSigAsRefundSig() public {
        // Identical field layout (address,address|uint256,uint256,uint256,uint256): a MintAuth sig reused as RefundAuth.
        _fundAndApprove(alice, address(m), _cost());
        vm.prank(alice);
        m.mint(alice);
        vm.warp(m.DEADLINE() + 1);
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);
        TacForgeMint.MintAuth memory ma = TacForgeMint.MintAuth({
            payer: alice, to: address(uint160(MINT_SIZE)), maxRelayerFee: 0, nonce: 7, deadline: block.timestamp + 1
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.mintDigest(ma));
        TacForgeMint.RefundAuth memory ra =
            TacForgeMint.RefundAuth({holder: alice, amount: MINT_SIZE, maxRelayerFee: 0, nonce: 7, deadline: ma.deadline});
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.refundBySig(ra, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    function test_BLOCKED_replayFactorySigOnMint() public {
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la =
            TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, factory.launchDigest(p, la));
        _fundAndApprove(alice, address(m), 100e18);
        TacForgeMint.MintAuth memory a =
            TacForgeMint.MintAuth({payer: alice, to: alice, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1});
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    function test_BLOCKED_replayAfterNonceUsed_viaMalleableVariants() public {
        _fundAndApprove(alice, address(m), 100e18);
        TacForgeMint.MintAuth memory a =
            TacForgeMint.MintAuth({payer: alice, to: alice, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.mintDigest(a));
        // high-s twin: (r, n - s, v ^ 1) recovers to the same signer
        bytes memory highS = abi.encodePacked(r, bytes32(SECP_N - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        // EIP-2098 compact
        bytes32 vs = bytes32(uint256(s) | (uint256(v - 27) << 255));
        bytes memory compact = abi.encodePacked(r, vs);

        // The high-s form IS accepted (Solady does not enforce low-s) ...
        vm.prank(relayer);
        m.mintBySig(a, highS, 0, _noPermit());
        assertEq(t.balanceOf(alice), MINT_SIZE);
        // ... but every alternate encoding of the same auth is stopped by the nonce.
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.mintBySig(a, compact, 0, _noPermit());
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    /*══════════════════════ 2. Signer recovery / 1271 ══════════════════════*/

    function test_BLOCKED_zeroAddressPayerWithGarbageSig() public {
        TacForgeMint.MintAuth memory a = TacForgeMint.MintAuth({
            payer: address(0), to: mallory, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1
        });
        bytes memory garbage = abi.encodePacked(bytes32(0), bytes32(0), uint8(0));
        vm.prank(mallory);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, garbage, 0, _noPermit());
    }

    function test_BLOCKED_payerIsMintContractOrActivator() public {
        // Contracts with TAC but no isValidSignature: the 1271 staticcall fails => BadSignature.
        MockRouter router = new MockRouter();
        TacForgeActivator act = new TacForgeActivator(address(router), address(tac));
        address[2] memory victims = [address(m), address(act)];
        for (uint256 i; i < 2; ++i) {
            TacForgeMint.MintAuth memory a = TacForgeMint.MintAuth({
                payer: victims[i], to: mallory, maxRelayerFee: 1e18, nonce: 1, deadline: block.timestamp + 1
            });
            vm.prank(mallory);
            vm.expectRevert(TacForgeMint.BadSignature.selector);
            m.mintBySig(a, hex"00", 1e18, _noPermit());
        }
    }

    /// Info: a permissive ERC-1271 wallet that has approved the mint can be drained of mints + fees by anyone.
    /// This is the wallet's bug, not TacForge's, but TacForge does accept 1271 signers.
    function test_ACCEPTED_I2_permissive1271WalletIsDrainable() public {
        PermissiveWallet w = new PermissiveWallet();
        _fundAndApprove(address(w), address(m), 100e18);
        TacForgeMint.MintAuth memory a = TacForgeMint.MintAuth({
            payer: address(w), to: mallory, maxRelayerFee: 100e18 - _cost(), nonce: 1, deadline: block.timestamp + 1
        });
        vm.prank(mallory);
        m.mintBySig(a, "", 100e18 - _cost(), _noPermit());
        assertEq(t.balanceOf(mallory), MINT_SIZE);
        assertEq(tac.balanceOf(mallory), 100e18 - _cost());
    }

    /// FIXED I-1: an EIP-7702-delegated EOA can still sign with its own key (ECDSA is checked before ERC-1271).
    function test_FIXED_I1_eip7702DelegatedEoaCanUseGaslessPaths() public {
        _fundAndApprove(alice, address(m), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp + 1 hours);
        Plain7702Delegate d = new Plain7702Delegate();
        vm.signAndAttachDelegation(address(d), alicePk);
        assertGt(alice.code.length, 0);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0, _noPermit());
        assertEq(t.balanceOf(alice), MINT_SIZE);
    }

    /// A delegated EOA's delegate can't be used to forge: a wrong key still fails, and a delegate without
    /// isValidSignature gives no fallback.
    function test_FIXED_I1_delegatedEoaStillRejectsOtherKeys() public {
        _fundAndApprove(alice, address(m), 100e18);
        TacForgeMint.MintAuth memory a =
            TacForgeMint.MintAuth({payer: alice, to: mallory, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, m.mintDigest(a));
        vm.signAndAttachDelegation(address(new Plain7702Delegate()), alicePk);
        vm.prank(mallory);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    /*══════════════════════ 3. Front-running ══════════════════════*/

    function test_BLOCKED_frontRunnerCannotRaiseFeeOrRedirect() public {
        _fundAndApprove(alice, address(m), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0.2e18, 1, block.timestamp + 1 hours);
        // Mallory front-runs the honest relayer: she can only take <= the signed cap and the tokens still go to alice.
        vm.prank(mallory);
        vm.expectRevert(TacForgeMint.FeeTooHigh.selector);
        m.mintBySig(a, sig, 0.2e18 + 1, _noPermit());
        a.to = mallory;
        vm.prank(mallory);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, sig, 0.2e18, _noPermit());
    }

    /// Low (relayer griefing): a third party submits the same payload with relayerFee = 0. The honest relayer's
    /// transaction then reverts (NonceUsed) and it pays gas for nothing. The griefer pays about the same gas and earns nothing.
    function test_ACCEPTED_L3_thirdPartyZeroFeeFrontRunBurnsRelayerGas() public {
        _fundAndApprove(alice, address(m), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0.2e18, 1, block.timestamp + 1 hours);
        vm.prank(mallory);
        m.mintBySig(a, sig, 0, _noPermit()); // front-run
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.mintBySig(a, sig, 0.2e18, _noPermit());
        assertEq(tac.balanceOf(relayer), 0);
    }

    /// Low (relayer griefing by the signer): after handing a relayer a signed auth, the payer revokes the allowance
    /// (or moves TAC away). The relayer's transaction reverts.
    function test_ACCEPTED_L4_signerRevokesAfterSigning() public {
        _fundAndApprove(alice, address(m), 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0.2e18, 1, block.timestamp + 1 hours);
        vm.prank(alice);
        tac.approve(address(m), 0);
        vm.prank(relayer);
        vm.expectRevert(SafeTransferLib.TransferFromFailed.selector);
        m.mintBySig(a, sig, 0.2e18, _noPermit());
    }

    /// FIXED L-2: a signer can cancel a signed authorisation (with or without a permit) by burning its nonce.
    function test_FIXED_L2_signedAuthCanBeCancelled() public {
        tac.mint(alice, 100e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp + 1 hours);
        TacForgeMint.Permit memory p = _permitSig(address(tac), alicePk, address(m), _cost(), block.timestamp + 1 hours);
        vm.expectEmit(address(m));
        emit TacForgeMint.NonceCancelled(alice, 1);
        vm.prank(alice);
        m.cancelNonce(1);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.mintBySig(a, sig, 0, p);
        assertEq(t.balanceOf(alice), 0);
        assertEq(tac.balanceOf(alice), 100e18);
    }

    function test_FIXED_L2_launchAuthCanBeCancelled() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(factory), type(uint256).max);
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la =
            TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: 0, nonce: 9, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, factory.launchDigest(p, la));
        vm.prank(alice);
        factory.cancelNonce(9);
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.NonceUsed.selector);
        factory.createLaunchBySig(p, la, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    /*══════════════════════ 4/5. Fees, bounty, refunds ══════════════════════*/

    /// FIXED L-1: the graduation bounty goes to the relayer, which pays the graduation gas, not to the signer.
    function test_FIXED_L1_graduationBountyGoesToTheRelayer() public {
        _mintMany(m, 0, MINTS - 1);
        address carol = makeAddr("carol");
        _fundAndApprove(alice, address(m), _cost() + 0.1e18);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, carol, 0.1e18, 2, block.timestamp + 1 hours);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0.1e18, _noPermit());
        assertTrue(m.graduated());
        assertEq(tac.balanceOf(relayer), 0.1e18 + 2.625e18, "fee + bounty to the gas payer");
        assertEq(tac.balanceOf(alice), 0, "signer paid exactly cost + signed fee");
        assertEq(t.balanceOf(carol), MINT_SIZE);
    }

    /// ACCEPTED (router path of L-1): the escrow is msg.sender, so the bounty is swept to the recipe's user, and the bot
    /// is paid only by the tip. The activator bot simulates and only runs a recipe whose tip covers its gas, and the UI
    /// raises the tip on a graduating mint (the user gets the 1 TAC bounty back).
    function test_ACCEPTED_activatorPathBountyGoesToUser() public {
        MockRouter router = new MockRouter();
        TacForgeActivator act = new TacForgeActivator(address(router), address(tac));
        _mintMany(m, 0, MINTS - 1);
        address user = makeAddr("user");
        address bot = makeAddr("bot");
        IConfidentialRouter.ExitRecipe memory r = _recipe(router, act, user, 0.05e18);
        tac.mint(address(router), _cost() + 0.05e18);
        vm.prank(bot);
        act.activate(r);
        assertTrue(m.graduated());
        assertEq(tac.balanceOf(bot), 0.05e18);
        assertEq(tac.balanceOf(user), 2.625e18, "bounty to the user, not the gas payer");
    }

    function test_BLOCKED_refundFeeTheft() public {
        _fundAndApprove(alice, address(m), _cost());
        vm.prank(alice);
        m.mint(alice);
        vm.warp(m.DEADLINE() + 1);
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);
        TacForgeMint.RefundAuth memory ra = TacForgeMint.RefundAuth({
            holder: alice, amount: MINT_SIZE, maxRelayerFee: 0.1e18, nonce: 1, deadline: block.timestamp + 1
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.refundDigest(ra));
        bytes memory sig = abi.encodePacked(r, s, v);
        vm.prank(mallory);
        vm.expectRevert(TacForgeMint.FeeTooHigh.selector);
        m.refundBySig(ra, sig, 0.1e18 + 1, _noPermit());
        uint256 mBefore = tac.balanceOf(address(m));
        vm.prank(mallory);
        uint256 out = m.refundBySig(ra, sig, 0.1e18, _noPermit());
        assertEq(out, _cost());
        assertEq(tac.balanceOf(mallory), 0.1e18);
        assertEq(tac.balanceOf(alice), _cost() - 0.1e18);
        assertEq(mBefore - tac.balanceOf(address(m)), out, "contract pays exactly tacOut, fee is inside it");
    }

    /// Rounding: splitting a refund into tiny pieces only loses value for the refunder (floor rounding).
    function test_BLOCKED_refundRoundingExploit() public {
        _fundAndApprove(alice, address(m), _cost());
        vm.prank(alice);
        m.mint(alice);
        vm.warp(m.DEADLINE() + 1);
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);
        uint256 got;
        vm.prank(alice);
        got += m.refund(1); // 1 wei of token -> floor(0.2525e18 / 2e22) = 0
        vm.prank(alice);
        got += m.refund(MINT_SIZE - 1);
        assertLe(got, _cost());
        assertEq(got, _cost() - 1, "loses one wei to rounding; never gains");
    }

    /*══════════════════════ 6. Activator / reentrancy ══════════════════════*/

    function _recipe(MockRouter router, TacForgeActivator act, address user, uint256 tip)
        internal
        view
        returns (IConfidentialRouter.ExitRecipe memory r)
    {
        router; // escrow == router in the mock
        r.exitedAsset = TAC_ID;
        r.finalRecipient = user;
        r.deadline = uint64(block.timestamp + 1 hours);
        r.calls = new IConfidentialRouter.ExitCall[](2);
        r.calls[0] = IConfidentialRouter.ExitCall({
            target: address(m), value: 0, token: address(tac), amount: _cost(), push: false,
            data: abi.encodeCall(TacForgeMint.mint, (user))
        });
        r.calls[1] = IConfidentialRouter.ExitCall({
            target: address(act), value: 0, token: address(tac), amount: tip, push: true,
            data: abi.encodeCall(TacForgeActivator.creditTip, (user))
        });
        r.sweepTokens = new address[](1);
        r.sweepTokens[0] = address(tac);
        r.minOuts = new uint256[](1);
    }

    /// Info: TAC that ends up in the activator without a matching creditTip (user error, a recipe that pushes
    /// but calls something else, a plain transfer) is claimable by anyone, either via creditTip(self) or by the
    /// next activate() caller.
    function test_ACCEPTED_I3_strandedActivatorTacIsClaimableByAnyone() public {
        MockRouter router = new MockRouter();
        TacForgeActivator act = new TacForgeActivator(address(router), address(tac));
        tac.mint(address(act), 3e18); // stranded
        vm.prank(mallory);
        act.creditTip(mallory);
        assertEq(tac.balanceOf(mallory), 3e18);

        // Or via the next activation: the bot gets tip + stranded balance.
        tac.mint(address(act), 2e18);
        address user = makeAddr("user");
        tac.mint(address(router), _cost() + 0.1e18);
        vm.prank(mallory);
        uint256 paid = act.activate(_recipe(router, act, user, 0.1e18));
        assertEq(paid, 2.1e18);
    }

    function test_BLOCKED_hostileRouterDoubleCreditTip() public {
        HostileRouter hr = new HostileRouter();
        TacForgeActivator act = new TacForgeActivator(address(hr), address(tac));
        tac.mint(address(hr), 1e18);
        HostileRouter.Raw[] memory s = new HostileRouter.Raw[](4);
        s[0] = HostileRouter.Raw(address(tac), abi.encodeCall(tac.transfer, (address(act), 1e18)));
        s[1] = HostileRouter.Raw(address(act), abi.encodeCall(TacForgeActivator.creditTip, (mallory)));
        s[2] = HostileRouter.Raw(address(act), abi.encodeCall(TacForgeActivator.creditTip, (mallory)));
        s[3] = HostileRouter.Raw(address(act), abi.encodeCall(TacForgeActivator.creditTip, (address(0))));
        hr.setScript(s);
        IConfidentialRouter.ExitRecipe memory r;
        vm.prank(relayer);
        uint256 paid = act.activate(r);
        assertEq(paid, 1e18, "credited once");
        assertEq(tac.balanceOf(relayer), 1e18);
        assertEq(tac.balanceOf(mallory), 0, "refundTo ignored inside activate");
        assertEq(tac.balanceOf(address(act)), 0);
    }

    function test_BLOCKED_hostileRouterReentersActivate() public {
        HostileRouter hr = new HostileRouter();
        TacForgeActivator act = new TacForgeActivator(address(hr), address(tac));
        HostileRouter.Raw[] memory s = new HostileRouter.Raw[](1);
        IConfidentialRouter.ExitRecipe memory empty;
        s[0] = HostileRouter.Raw(address(act), abi.encodeCall(TacForgeActivator.activate, (empty)));
        hr.setScript(s);
        vm.prank(relayer);
        vm.expectRevert(TacForgeActivator.Reentered.selector);
        act.activate(empty);
    }

    /// Escrow-side reentrancy: a recipe mints twice in one activation, or mints and refunds/re-enters.
    function test_BLOCKED_hostileRouterDoubleMint() public {
        HostileRouter hr = new HostileRouter();
        TacForgeActivator act = new TacForgeActivator(address(hr), address(tac));
        tac.mint(address(hr), 2 * _cost());
        HostileRouter.Raw[] memory s = new HostileRouter.Raw[](3);
        s[0] = HostileRouter.Raw(address(tac), abi.encodeCall(tac.approve, (address(m), 2 * _cost())));
        s[1] = HostileRouter.Raw(address(m), abi.encodeCall(TacForgeMint.mint, (mallory)));
        s[2] = HostileRouter.Raw(address(m), abi.encodeCall(TacForgeMint.mint, (mallory)));
        hr.setScript(s);
        IConfidentialRouter.ExitRecipe memory r;
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.OneMintPerTransaction.selector);
        act.activate(r);
    }

    /// The tip can't be credited to a different activate() caller: transient slots are per-transaction and
    /// cleared before the payout, so a second activation in a later tx sees no pending tip.
    function test_BLOCKED_tipLeaksToNextActivator() public {
        MockRouter router = new MockRouter();
        TacForgeActivator act = new TacForgeActivator(address(router), address(tac));
        address user = makeAddr("user");
        tac.mint(address(router), _cost() + 0.3e18);
        vm.prank(relayer);
        act.activate(_recipe(router, act, user, 0.3e18));
        assertEq(tac.balanceOf(relayer), 0.3e18);
        // next tx, by mallory, with a zero-tip recipe on another launch
        tac.mint(address(router), _cost());
        IConfidentialRouter.ExitRecipe memory r2 = _recipe(router, act, user, 0);
        r2.calls[0].target = address(m2);
        vm.prank(mallory);
        assertEq(act.activate(r2), 0);
        assertEq(tac.balanceOf(mallory), 0);
    }

    /*══════════════════════ 7. Factory ══════════════════════*/

    function test_BLOCKED_factoryParamSwapAndCrossChain() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(factory), type(uint256).max);
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la =
            TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: 1e18, nonce: 1, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, factory.launchDigest(p, la));
        bytes memory sig = abi.encodePacked(r, s, v);
        // swap metadata / symbol
        TacForgeFactory.LaunchParams memory q = _params();
        q.metadataURI = "ipfs://evil";
        vm.prank(mallory);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(q, la, sig, 0, _noPermit());
        // claim a different creator
        TacForgeFactory.LaunchAuth memory lb = TacForgeFactory.LaunchAuth({
            creator: mallory, maxRelayerFee: la.maxRelayerFee, nonce: la.nonce, deadline: la.deadline
        });
        vm.prank(mallory);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(p, lb, sig, 0, _noPermit());
        // other chain
        // vm.getChainId(), not block.chainid: under via-IR (forge coverage --ir-minimum) a block.chainid read can be
        // re-evaluated after vm.chainId(), which made the restore below set the wrong chain (SECURITY.md §8).
        uint256 cid = vm.getChainId();
        vm.chainId(cid + 5);
        vm.prank(mallory);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(p, la, sig, 0, _noPermit());
        vm.chainId(cid);
        vm.prank(mallory);
        factory.createLaunchBySig(p, la, sig, 1e18, _noPermit());
        assertEq(tac.balanceOf(mallory), 1e18);
    }

    /// Typehash/encoding: verify the factory digest against an independent EIP-712 encoding with nested struct.
    function test_BLOCKED_factoryTypehashMismatch() public view {
        TacForgeFactory.LaunchParams memory p = _params();
        TacForgeFactory.LaunchAuth memory la =
            TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: 3, nonce: 4, deadline: 5});
        bytes32 paramsType = keccak256("LaunchParams(string name,string symbol,string metadataURI)");
        bytes32 authType = keccak256(
            "LaunchAuth(address creator,LaunchParams params,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)LaunchParams(string name,string symbol,string metadataURI)"
        );
        bytes32 ph = keccak256(
            abi.encode(paramsType, keccak256(bytes(p.name)), keccak256(bytes(p.symbol)), keccak256(bytes(p.metadataURI)))
        );
        bytes32 sh = keccak256(abi.encode(authType, alice, ph, uint256(3), uint256(4), uint256(5)));
        (, string memory name, string memory version, uint256 chainId, address vc,,) = factory.eip712Domain();
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                chainId,
                vc
            )
        );
        assertEq(factory.launchDigest(p, la), keccak256(abi.encodePacked("\x19\x01", domain, sh)));
        // Refund digest too
        TacForgeMint.RefundAuth memory ra =
            TacForgeMint.RefundAuth({holder: alice, amount: 1, maxRelayerFee: 2, nonce: 3, deadline: 4});
        bytes32 rsh = keccak256(
            abi.encode(
                keccak256("RefundAuth(address holder,uint256 amount,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)"),
                alice, uint256(1), uint256(2), uint256(3), uint256(4)
            )
        );
        assertEq(m.refundDigest(ra), _eip712Digest(address(m), rsh));
    }

    /// Info: MintAuth and RefundAuth share one nonce space per launch. A UI that numbers mint and refund
    /// nonces independently will see the second action revert with NonceUsed.
    function test_ACCEPTED_I4_mintAndRefundShareNonceSpace() public {
        _fundAndApprove(alice, address(m), _cost());
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp + 30 days);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0, _noPermit());
        vm.warp(m.DEADLINE() + 1);
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);
        TacForgeMint.RefundAuth memory ra = TacForgeMint.RefundAuth({
            holder: alice, amount: MINT_SIZE, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.refundDigest(ra));
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.refundBySig(ra, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    /// Deadline edge: the signature is valid at exactly a.deadline, and mint is open at exactly DEADLINE;
    /// at DEADLINE refunds are not yet open (no overlap where both mint and refund are possible).
    function test_BLOCKED_deadlineEdgeOverlap() public {
        _fundAndApprove(alice, address(m), _cost());
        vm.warp(m.DEADLINE());
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuthFor(m, alice, 0, 1, block.timestamp);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0, _noPermit());
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);
        vm.prank(alice);
        vm.expectRevert(TacForgeMint.NotFailed.selector);
        m.refund(MINT_SIZE);
    }
}
