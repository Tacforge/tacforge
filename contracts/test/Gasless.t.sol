// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Base} from "./Base.t.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";

/// G12: gasless paths are non-custodial. A relayer can't change the action, raise its fee above the signed cap,
/// replay a signature, or keep the user's funds.
contract GaslessTest is Base {
    TacForgeMint internal m;
    TacForgeToken internal t;

    uint256 internal alicePk = 0xA11CE;
    address internal alice;

    function setUp() public override {
        super.setUp();
        alice = vm.addr(alicePk);
        (m, t) = _launch();
    }

    function _mintAuth(address to, uint256 maxFee, uint256 nonce, uint256 deadline)
        internal
        view
        returns (TacForgeMint.MintAuth memory a, bytes memory sig)
    {
        a = TacForgeMint.MintAuth({payer: alice, to: to, maxRelayerFee: maxFee, nonce: nonce, deadline: deadline});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.mintDigest(a));
        sig = abi.encodePacked(r, s, v);
    }

    /*──────── mintBySig ────────*/

    function test_G12_mintBySigWithPermit_noApprovalTxNoEth() public {
        uint256 cost = PRICE + PRICE / 100;
        uint256 fee = 0.5e18;
        tac.mint(alice, cost + fee);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, fee, 1, block.timestamp + 1 hours);
        TacForgeMint.Permit memory p = _permitSig(address(tac), alicePk, address(m), cost + fee, block.timestamp + 1 hours);

        vm.prank(relayer);
        m.mintBySig(a, sig, fee, p);

        assertEq(t.balanceOf(alice), MINT_SIZE);
        assertEq(tac.balanceOf(alice), 0);
        assertEq(tac.balanceOf(relayer), fee, "relayer paid by msg.sender rule");
        assertEq(alice.balance, 0, "alice never needed ETH");
    }

    function test_G12_mintBySig_permitFrontRunStillWorks() public {
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(alice, cost);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 0, 1, block.timestamp + 1 hours);
        TacForgeMint.Permit memory p = _permitSig(address(tac), alicePk, address(m), cost, block.timestamp + 1 hours);
        // Someone submits the permit first.
        tac.permit(alice, address(m), cost, p.deadline, p.v, p.r, p.s);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0, p); // the failed permit is ignored; the allowance stands
        assertEq(t.balanceOf(alice), MINT_SIZE);
    }

    function test_G12_relayerCannotChargeMoreThanSigned() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(m), type(uint256).max);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 1e18, 1, block.timestamp + 1 hours);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.FeeTooHigh.selector);
        m.mintBySig(a, sig, 1e18 + 1, _noPermit());
    }

    function test_G12_relayerCannotRedirectTheTokens() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(m), type(uint256).max);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 0, 1, block.timestamp + 1 hours);
        a.to = relayer;
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, sig, 0, _noPermit());
    }

    function test_G12_signatureCannotBeReplayed() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(m), type(uint256).max);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 0, 7, block.timestamp + 1 hours);
        vm.prank(relayer);
        m.mintBySig(a, sig, 0, _noPermit());
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.mintBySig(a, sig, 0, _noPermit());
        assertEq(m.minted(), 1);
    }

    function test_G12_expiredSignatureRejected() public {
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 0, 1, block.timestamp + 10);
        vm.warp(block.timestamp + 11);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.Expired.selector);
        m.mintBySig(a, sig, 0, _noPermit());
    }

    function test_G12_wrongSignerRejected() public {
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(m), type(uint256).max);
        TacForgeMint.MintAuth memory a =
            TacForgeMint.MintAuth({payer: alice, to: alice, maxRelayerFee: 0, nonce: 1, deadline: block.timestamp + 1});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, m.mintDigest(a));
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.mintBySig(a, abi.encodePacked(r, s, v), 0, _noPermit());
    }

    function test_G12_signatureForOneLaunchDoesNotWorkOnAnother() public {
        (TacForgeMint m2,) = _launch();
        tac.mint(alice, 100e18);
        vm.startPrank(alice);
        tac.approve(address(m), type(uint256).max);
        tac.approve(address(m2), type(uint256).max);
        vm.stopPrank();
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(alice, 0, 1, block.timestamp + 1 hours);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m2.mintBySig(a, sig, 0, _noPermit());
    }

    function test_G12_digestMatchesStandardEip712() public view {
        TacForgeMint.MintAuth memory a =
            TacForgeMint.MintAuth({payer: alice, to: alice, maxRelayerFee: 3, nonce: 4, deadline: 5});
        bytes32 structHash = keccak256(abi.encode(m.MINT_AUTH_TYPEHASH(), alice, alice, 3, 4, 5));
        assertEq(m.mintDigest(a), _eip712Digest(address(m), structHash));
    }

    function test_bountyGoesToTheRelayerThatPaysGraduationGas() public {
        _mintMany(m, 0, MINTS - 1);
        address bob = makeAddr("bob");
        uint256 cost = PRICE + PRICE / 100;
        uint256 fee = 0.4e18;
        tac.mint(alice, cost + fee);
        vm.prank(alice);
        tac.approve(address(m), cost + fee);
        (TacForgeMint.MintAuth memory a, bytes memory sig) = _mintAuth(bob, fee, 9, block.timestamp + 1 hours);
        vm.prank(relayer);
        m.mintBySig(a, sig, fee, _noPermit());
        assertTrue(m.graduated());
        assertEq(t.balanceOf(bob), MINT_SIZE, "tokens to the chosen recipient");
        assertEq(tac.balanceOf(alice), 0, "the payer pays the normal price; the gas payer gets the bounty");
        assertEq(tac.balanceOf(relayer), fee + 2.625e18, "relayer: its fee plus the graduation bounty for the gas it paid");
    }

    /*──────── refundBySig ────────*/

    function _refundAuth(uint256 amount, uint256 maxFee, uint256 nonce)
        internal
        view
        returns (TacForgeMint.RefundAuth memory a, bytes memory sig)
    {
        a = TacForgeMint.RefundAuth({holder: alice, amount: amount, maxRelayerFee: maxFee, nonce: nonce, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, m.refundDigest(a));
        sig = abi.encodePacked(r, s, v);
    }

    function _aliceMints() internal {
        uint256 cost = PRICE + PRICE / 100;
        tac.mint(alice, cost);
        vm.prank(alice);
        tac.approve(address(m), cost);
        vm.prank(alice);
        m.mint(alice);
    }

    function test_G12_refundBySig_feeComesOutOfPayout() public {
        _aliceMints();
        vm.warp(m.DEADLINE() + 1);
        uint256 fee = 0.1e18;
        (TacForgeMint.RefundAuth memory a, bytes memory sig) = _refundAuth(MINT_SIZE, fee, 1);
        TacForgeMint.Permit memory p = _permitSig(address(t), alicePk, address(m), MINT_SIZE, block.timestamp + 1 hours);
        vm.prank(relayer);
        uint256 out = m.refundBySig(a, sig, fee, p);
        assertEq(out, PRICE + PRICE / 100);
        assertEq(tac.balanceOf(alice), out - fee);
        assertEq(tac.balanceOf(relayer), fee);
        assertEq(t.balanceOf(alice), 0);
    }

    function test_G12_refundBySig_guards() public {
        _aliceMints();
        vm.warp(m.DEADLINE() + 1);
        vm.prank(alice);
        t.approve(address(m), MINT_SIZE);

        (TacForgeMint.RefundAuth memory a, bytes memory sig) = _refundAuth(MINT_SIZE, 1e18, 1);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.FeeTooHigh.selector);
        m.refundBySig(a, sig, 1e18 + 1, _noPermit());

        TacForgeMint.RefundAuth memory tampered = TacForgeMint.RefundAuth({
            holder: a.holder, amount: MINT_SIZE / 2, maxRelayerFee: a.maxRelayerFee, nonce: a.nonce, deadline: a.deadline
        });
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.BadSignature.selector);
        m.refundBySig(tampered, sig, 0, _noPermit());

        // A signed cap bigger than the payout is still bounded by the payout.
        (TacForgeMint.RefundAuth memory tiny, bytes memory tinySig) = _refundAuth(1, 1e18, 2);
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.FeeTooHigh.selector);
        m.refundBySig(tiny, tinySig, 1, _noPermit());

        vm.prank(relayer);
        m.refundBySig(a, sig, 0, _noPermit());
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.NonceUsed.selector);
        m.refundBySig(a, sig, 0, _noPermit());

        vm.warp(block.timestamp + 2 hours);
        (TacForgeMint.RefundAuth memory late, bytes memory lateSig) = _refundAuth(1, 0, 3);
        late.deadline = block.timestamp - 1;
        vm.prank(relayer);
        vm.expectRevert(TacForgeMint.Expired.selector);
        m.refundBySig(late, lateSig, 0, _noPermit());
    }

    /*──────── createLaunchBySig ────────*/

    function _launchAuth(TacForgeFactory.LaunchParams memory p, uint256 maxFee, uint256 nonce)
        internal
        view
        returns (TacForgeFactory.LaunchAuth memory a, bytes memory sig)
    {
        a = TacForgeFactory.LaunchAuth({creator: alice, maxRelayerFee: maxFee, nonce: nonce, deadline: block.timestamp + 1 hours});
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, factory.launchDigest(p, a));
        sig = abi.encodePacked(r, s, v);
    }

    function test_G12_createLaunchBySig_creatorNeedsNoEth() public {
        TacForgeFactory.LaunchParams memory p = _params();
        uint256 fee = 2e18;
        tac.mint(alice, 20e18 + fee);
        (TacForgeFactory.LaunchAuth memory a, bytes memory sig) = _launchAuth(p, fee, 1);
        TacForgeMint.Permit memory permit =
            _permitSig(address(tac), alicePk, address(factory), 20e18 + fee, block.timestamp + 1 hours);
        uint256 treasuryBefore = tac.balanceOf(address(treasury));
        vm.prank(relayer);
        (address mintAddr,) = factory.createLaunchBySig(p, a, sig, fee, permit);
        assertEq(TacForgeMint(mintAddr).CREATOR(), alice);
        assertEq(TacForgeMint(mintAddr).PRICE(), 0.25e18);
        assertEq(tac.balanceOf(relayer), fee);
        assertEq(tac.balanceOf(address(treasury)) - treasuryBefore, 20e18);
        assertEq(tac.balanceOf(alice), 0);
    }

    function test_G12_createLaunchBySig_guards() public {
        TacForgeFactory.LaunchParams memory p = _params();
        tac.mint(alice, 100e18);
        vm.prank(alice);
        tac.approve(address(factory), type(uint256).max);
        (TacForgeFactory.LaunchAuth memory a, bytes memory sig) = _launchAuth(p, 1e18, 1);

        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.FeeTooHigh.selector);
        factory.createLaunchBySig(p, a, sig, 2e18, _noPermit());

        TacForgeFactory.LaunchParams memory changed = _params();
        changed.name = "Changed Name"; // the relayer tries to change what was signed
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.BadSignature.selector);
        factory.createLaunchBySig(changed, a, sig, 0, _noPermit());

        vm.prank(relayer);
        factory.createLaunchBySig(p, a, sig, 0, _noPermit());
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.NonceUsed.selector);
        factory.createLaunchBySig(p, a, sig, 0, _noPermit());

        (TacForgeFactory.LaunchAuth memory b, bytes memory sigB) = _launchAuth(p, 0, 2);
        vm.warp(b.deadline + 1);
        vm.prank(relayer);
        vm.expectRevert(TacForgeFactory.Expired.selector);
        factory.createLaunchBySig(p, b, sigB, 0, _noPermit());
    }
}
