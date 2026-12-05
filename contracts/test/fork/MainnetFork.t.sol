// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";
import {stdStorage, StdStorage} from "forge-std/StdStorage.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {TacForgeFactory} from "../../src/TacForgeFactory.sol";
import {TacForgeMint} from "../../src/TacForgeMint.sol";
import {TacForgeToken} from "../../src/TacForgeToken.sol";
import {TacForgeActivator} from "../../src/TacForgeActivator.sol";
import {Treasury} from "../../src/Treasury.sol";
import {TestDeploy} from "../TestDeploy.sol";
import {IConfidentialPool, ITacitPublicAmm, IConfidentialRouter} from "../../src/interfaces/ITacit.sol";

interface ITacMint {
    function mint(address to, uint256 amount) external;
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

/// The full cycle against the REAL Tacit contracts on an Ethereum mainnet fork:
/// launch → mints → (pre-graduation pool deposits blocked) → graduation into the real AMM → public swaps →
/// a post-graduation wrap. Plus: a mint run through the real ConfidentialRouter.activateExit by our activator,
/// and Tacit's pool retirement opening refunds. No keys: TAC is minted by impersonating its minter, the pool.
contract MainnetForkTest is Test {
    using stdStorage for StdStorage;

    // Addresses: docs/DEPLOYMENTS.md:31-35 and dapp/confidential-deployments.generated.js:13-18 (ref/tacit @ f8af997f).
    address constant POOL = 0x000000000Ed1eabD231Be41d93b719056F7febFC;
    address constant PUBLIC_AMM = 0x00000000E36C7EC997CC59DCda9E03673B448119;
    address constant ROUTER = 0x000000005dA3E3B73726af3c774Deeb9472D4992;
    address constant TAC = 0xA1313eb9f3A445606D9583bcAc3ebeB56a858279;
    bytes32 constant TAC_ID = 0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b; // docs/TAC.md:138
    uint256 constant FORK_BLOCK = 26_560_000;
    uint256 constant PRICE = 0.25e18;
    uint256 constant MINTS = 1050;
    uint256 constant MINT_SIZE = 10_000e18;

    TacForgeFactory factory;
    Treasury treasury;
    TacForgeActivator activator;
    address multisig = makeAddr("multisig");
    address creator = makeAddr("creator");

    function setUp() public {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string("https://eth-mainnet.public.blastapi.io"));
        vm.createSelectFork(rpc, FORK_BLOCK);
        treasury = new Treasury(multisig);
        factory = TestDeploy.factory(address(treasury), TAC, TAC_ID, POOL, PUBLIC_AMM);
        activator = new TacForgeActivator(ROUTER, TAC);
    }

    function _tac(address to, uint256 amount) internal {
        vm.prank(POOL); // TAC's MINTER() is the pool (docs/TAC.md:136)
        ITacMint(TAC).mint(to, amount);
    }

    function _launch() internal returns (TacForgeMint m, TacForgeToken t) {
        _tac(creator, 20e18);
        vm.prank(creator);
        ITacMint(TAC).approve(address(factory), 20e18);
        vm.prank(creator);
        (address ma, address ta) = factory.createLaunch(TacForgeFactory.LaunchParams("Fork Test", "FORK", "ipfs://fork"));
        m = TacForgeMint(ma);
        t = TacForgeToken(ta);
    }

    function _minter(uint256 i) internal pure returns (address) {
        return address(uint160(0xF0C0000 + i));
    }

    function _mintAs(TacForgeMint m, address who) internal {
        uint256 cost = PRICE + PRICE / 100;
        _tac(who, cost);
        vm.prank(who);
        ITacMint(TAC).approve(address(m), cost);
        vm.prank(who);
        m.mint(who);
    }

    function test_fork_tacitStateIsAsCited() public view {
        (bool registered, address underlying, uint256 unitScale,, bool poolMinted,) = IConfidentialPool(POOL).assets(TAC_ID);
        assertTrue(registered);
        assertEq(underlying, TAC);
        assertEq(unitScale, 1e10);
        assertTrue(poolMinted);
        assertEq(IConfidentialPool(POOL).successor(), address(0), "pool not retired at the fork block");
    }

    function test_fork_fullCycle_launchMintGraduateSwapWrap() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        bytes32 tokenId = m.TOKEN_ASSET_ID();

        // Registered in the REAL pool as an escrow asset at 8 decimals.
        (bool registered, address underlying, uint256 unitScale,, bool poolMinted,) = IConfidentialPool(POOL).assets(tokenId);
        assertTrue(registered);
        assertEq(underlying, address(t));
        assertEq(unitScale, 1e10);
        assertFalse(poolMinted);

        _mintAs(m, _minter(0));

        // G10 on the real pool: wrap and public-AMM deposits of the token revert before graduation.
        vm.startPrank(_minter(0));
        t.approve(POOL, MINT_SIZE);
        vm.expectRevert();
        IConfidentialPool(POOL).wrap(tokenId, MINT_SIZE, bytes32(uint256(1)));
        t.approve(PUBLIC_AMM, MINT_SIZE);
        vm.stopPrank();
        _tac(_minter(0), 1e18);
        vm.startPrank(_minter(0));
        ITacMint(TAC).approve(PUBLIC_AMM, 1e18);
        vm.expectRevert();
        ITacitPublicAmm(PUBLIC_AMM).createPairAndAddLiquidityPublic(tokenId, TAC_ID, 30, MINT_SIZE, 1e18, 0, 0, _minter(0));
        // G14: no transfer to anyone else either.
        vm.expectRevert(TacForgeToken.TokensLockedUntilGraduation.selector);
        t.transfer(_minter(1), 1);
        vm.stopPrank();

        // Griefing attempt: someone creates the empty pool slot early. Graduation must still found it at the spec price.
        IConfidentialPool(POOL).createPair(tokenId, TAC_ID, 30, 0, bytes32(0), 0);

        for (uint256 i = 1; i < MINTS - 1; ++i) {
            _mintAs(m, _minter(i));
        }
        assertFalse(m.graduated());
        uint256 treasuryBefore = ITacMint(TAC).balanceOf(address(treasury));
        _mintAs(m, _minter(MINTS - 1));

        _checkGraduation(m, t, tokenId, treasuryBefore);
        _checkLiquidityLocked(m, tokenId);
        address trader = _checkSwaps(t, tokenId);
        // Post-graduation: transfers and private wraps work.
        vm.startPrank(_minter(5));
        t.transfer(trader, 1e18);
        t.approve(POOL, MINT_SIZE - 1e18);
        IConfidentialPool(POOL).wrap(tokenId, MINT_SIZE - 1e18, bytes32(uint256(5)));
        vm.stopPrank();
        assertEq(t.balanceOf(_minter(5)), 0);
    }

    function _checkGraduation(TacForgeMint m, TacForgeToken t, bytes32 tokenId, uint256 treasuryBefore) internal view {
        // G5: graduated once, into the real AMM, at exactly the spec reserves and price.
        assertTrue(m.graduated());
        assertTrue(t.unlocked());
        (bool init, bytes32 assetA,, uint256 rA, uint256 rB, uint32 feeBps, uint256 totalShares) =
            IConfidentialPool(POOL).pools(m.POOL_ID());
        assertTrue(init);
        assertEq(feeBps, 30);
        (uint256 tokenReserve, uint256 tacReserve) = assetA == tokenId ? (rA, rB) : (rB, rA);
        assertEq(tokenReserve, 10_500_000e8);
        assertEq(tacReserve, 262.5e8, "1,050 x 0.25 TAC: exactly the mint price");
        assertEq(tacReserve * 1e10 * MINT_SIZE, PRICE * tokenReserve * 1e10, "opens at exactly the mint price");
        assertEq(m.lpShares(), FixedPointMathLib.sqrt(tokenReserve * tacReserve) - 1000);
        assertEq(totalShares, m.lpShares() + 1000, "every removable share belongs to the mint contract");
        assertEq(ITacMint(TAC).balanceOf(address(treasury)), treasuryBefore, "no mint fee reaches the Treasury");
        assertEq(ITacMint(TAC).balanceOf(address(m)), 0);
        assertEq(t.balanceOf(address(m)), 0);

    }

    function _checkLiquidityLocked(TacForgeMint m, bytes32 tokenId) internal {
        // G6 on the real AMM: nobody else can remove; the shares really are the mint contract's.
        assertEq(ITacitPublicAmm(PUBLIC_AMM).lpOperator(address(m)), address(0));
        vm.prank(creator);
        vm.expectRevert();
        ITacitPublicAmm(PUBLIC_AMM).removeLiquidityPublicFrom(tokenId, TAC_ID, 30, 1, 0, 0, 0, address(m), creator);

    }

    function _checkSwaps(TacForgeToken t, bytes32 tokenId) internal returns (address trader) {
        // Public swaps through the real AMM, both ways.
        trader = makeAddr("trader");
        _tac(trader, 10e18);
        vm.startPrank(trader);
        ITacMint(TAC).approve(PUBLIC_AMM, 10e18);
        uint256 got = ITacitPublicAmm(PUBLIC_AMM).swapPublic(TAC_ID, tokenId, 30, 10e18, 1, 0, trader);
        assertGt(got, 0);
        // The pool opens at 262.5 TAC / 10.5M tokens; 10 TAC at that spot price would buy 400,000 tokens, so slippage and
        // the 0.3% fee must leave strictly fewer.
        assertLt(got, uint256(10e18) * 10_500_000e18 / 262.5e18, "no more than 10 TAC at the opening price buys");
        uint256 sellAmt = (got / 2 / 1e10) * 1e10;
        t.approve(PUBLIC_AMM, sellAmt);
        uint256 back = ITacitPublicAmm(PUBLIC_AMM).swapPublic(tokenId, TAC_ID, 30, sellAmt, 1, 0, trader);
        assertGt(back, 0);
        vm.stopPrank();
        console.log("swap: 10 TAC bought tokens (whole)", got / 1e18);

    }

    /// Proof that the graduated LP shares are credited to the mint contract in the REAL pool: impersonating it (which no
    /// real transaction can do, as it is a contract with no such code path) is the only way a removal succeeds.
    function test_fork_lpSharesBelongToMintContract() public {
        (TacForgeMint m,) = _launch();
        for (uint256 i; i < MINTS; ++i) {
            _mintAs(m, _minter(i));
        }
        bytes32 tokenId = m.TOKEN_ASSET_ID();
        vm.prank(makeAddr("anyone"));
        vm.expectRevert();
        ITacitPublicAmm(PUBLIC_AMM).removeLiquidityPublicFrom(tokenId, TAC_ID, 30, 1e6, 0, 0, 0, address(m), address(0xBEEF));
        vm.prank(address(m));
        ITacitPublicAmm(PUBLIC_AMM).removeLiquidityPublic(tokenId, TAC_ID, 30, 1e6, 0, 0, 0, address(0xBEEF));
        assertGt(ITacMint(TAC).balanceOf(address(0xBEEF)), 0);
    }

    /// G16 against the real Tacit AMM: the founding add is forced to revert at the sell-out (as if the AMM were paused),
    /// the 1,050th mint still lands and the launch is pending; once the AMM works again, anyone's retry graduates it
    /// into the real pool at exactly the mint price and pays that retrier the bounty.
    function test_fork_G16_failedGraduationThenRetryOnTheRealAmm() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        for (uint256 i; i < MINTS - 1; ++i) {
            _mintAs(m, _minter(i));
        }
        vm.mockCallRevert(
            PUBLIC_AMM, abi.encodeWithSelector(ITacitPublicAmm.createPairAndAddLiquidityPublic.selector), bytes("paused")
        );
        _mintAs(m, _minter(MINTS - 1));
        assertTrue(m.graduationPending());
        assertFalse(t.unlocked());
        assertEq(ITacMint(TAC).balanceOf(address(m)), MINTS * (PRICE + PRICE / 100));
        vm.clearMockedCalls();

        address retrier = makeAddr("retrier");
        vm.prank(retrier);
        assertTrue(m.retryGraduation());
        assertTrue(m.graduated());
        assertTrue(t.unlocked());
        assertEq(ITacMint(TAC).balanceOf(retrier), m.GRADUATION_BOUNTY());
        assertEq(ITacMint(TAC).balanceOf(_minter(MINTS - 1)), 0);
        (,,, uint256 rA, uint256 rB,, uint256 totalShares) = IConfidentialPool(POOL).pools(m.POOL_ID());
        (uint256 tokenR, uint256 tacR) = m.TOKEN_ASSET_ID() < TAC_ID ? (rA, rB) : (rB, rA);
        assertEq(tokenR, 10_500_000e8);
        assertEq(tacR, 262.5e8);
        assertEq(totalShares, m.lpShares() + 1000);
    }

    /// Measures, against the real Tacit AMM, the gas of a normal mint and of the graduating mint, which sizes the
    /// gas-spike threshold above which the 2.625 TAC bounty no longer covers graduation (SPEC §2.4).
    function test_fork_graduationGasIsCoveredByTheBounty() public {
        (TacForgeMint m,) = _launch();
        for (uint256 i; i < MINTS - 2; ++i) {
            _mintAs(m, _minter(i));
        }
        uint256 normal = _mintGas(m, _minter(MINTS - 2)); // mint 1,049: a fresh address, like every minter here
        uint256 last = _mintGas(m, _minter(MINTS - 1)); // mint 1,050 graduates
        assertTrue(m.graduated());
        console.log("normal mint gas      ", normal);
        console.log("graduating mint gas  ", last);
        console.log("graduation extra gas ", last - normal);
        // The bounty (2.625 TAC; ~1,094 TAC per ETH on Tacit's pool, 2026-12-04) must cover the extra gas at 2.5 gwei.
        assertLt((last - normal) * 2.5 gwei * 1094, m.GRADUATION_BOUNTY());
    }

    /// Execution gas of one mint by `who`, as its own call (before refunds; excludes the 21k base cost of a transaction).
    function _mintGas(TacForgeMint m, address who) internal returns (uint256) {
        _tac(who, PRICE + PRICE / 100);
        vm.prank(who);
        ITacMint(TAC).approve(address(m), PRICE + PRICE / 100);
        vm.prank(who);
        m.mint(who);
        // Read Vm.lastCallGas() raw: word 1 is gasTotalUsed (the struct's field types differ across forge-std versions).
        (bool ok, bytes memory ret) = address(vm).staticcall(abi.encodeWithSignature("lastCallGas()"));
        require(ok, "lastCallGas");
        (, uint256 used) = abi.decode(ret, (uint256, uint256));
        return used;
    }

    /// The private-TAC path (SPEC §6.2) through the REAL ConfidentialRouter: a recipe escrow holding TAC (as a settled
    /// exit would leave it) runs mint(user) and pays a tip, activated by our activator. No proof is needed for this
    /// part. The settle that funds the escrow needs a real SP1 proof and is not tested here.
    function test_fork_routerRecipeMintsViaActivator() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        address user = makeAddr("private user");
        address bot = makeAddr("bot");
        uint256 cost = PRICE + PRICE / 100;
        uint256 tip = 0.5e18;

        IConfidentialRouter.ExitRecipe memory r;
        r.exitedAsset = TAC_ID;
        r.feeAsset = TAC;
        r.finalRecipient = user;
        r.deadline = uint64(block.timestamp + 1 hours);
        r.nonce = 42;
        r.calls = new IConfidentialRouter.ExitCall[](2);
        r.calls[0] = IConfidentialRouter.ExitCall(address(m), 0, TAC, cost, false, abi.encodeCall(TacForgeMint.mint, (user)));
        r.calls[1] = IConfidentialRouter.ExitCall(
            address(activator), 0, TAC, tip, true, abi.encodeCall(TacForgeActivator.creditTip, (user))
        );
        r.sweepTokens = new address[](1);
        r.sweepTokens[0] = TAC;
        r.minOuts = new uint256[](1);

        address escrow = IConfidentialRouter(ROUTER).escrowAddressFor(r);
        _tac(escrow, cost + tip + 1e18); // what a settled unwrap-to-escrow would deliver
        vm.prank(bot);
        uint256 paid = activator.activate(r);

        assertEq(paid, tip);
        assertEq(ITacMint(TAC).balanceOf(bot), tip);
        assertEq(t.balanceOf(user), MINT_SIZE);
        assertEq(ITacMint(TAC).balanceOf(user), 1e18, "leftover swept to the user");
        assertEq(ITacMint(TAC).balanceOf(escrow), 0);
        assertEq(ITacMint(TAC).balanceOf(address(activator)), 0);
        assertEq(m.minted(), 1);
    }

    /// Tacit's pool is retired (successor set by createNextGen): minting stops and refunds open at once (G13).
    function test_fork_retirementOpensRefunds() public {
        (TacForgeMint m, TacForgeToken t) = _launch();
        for (uint256 i; i < 3; ++i) {
            _mintAs(m, _minter(i));
        }
        stdstore.target(POOL).sig("successor()").checked_write(address(0x5ECC));
        assertEq(IConfidentialPool(POOL).successor(), address(0x5ECC));

        address late = makeAddr("late");
        _tac(late, 10e18);
        vm.prank(late);
        ITacMint(TAC).approve(address(m), 10e18);
        vm.prank(late);
        vm.expectRevert(TacForgeMint.PoolRetired.selector);
        m.mint(late);

        for (uint256 i; i < 3; ++i) {
            vm.prank(_minter(i));
            t.approve(address(m), MINT_SIZE);
            vm.prank(_minter(i));
            assertEq(m.refund(MINT_SIZE), PRICE + PRICE / 100);
        }
        assertEq(ITacMint(TAC).balanceOf(address(m)), 0);
    }

    /// The TacForge contracts never implement EIP-1271, so Permit2's standing TAC allowance can't move TAC they hold (G11).
    function test_fork_permit2CannotMoveEscrowedTac() public {
        (TacForgeMint m,) = _launch();
        _mintAs(m, _minter(0));
        address permit2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
        assertGt(permit2.code.length, 0);
        (bool ok, bytes memory ret) =
            address(m).staticcall(abi.encodeWithSignature("isValidSignature(bytes32,bytes)", bytes32(0), ""));
        assertTrue(!ok || ret.length == 0);
        // Permit2 can only spend for an owner whose signature it can verify; a contract without 1271 can't sign.
        assertEq(ITacMint(TAC).balanceOf(address(m)), PRICE + PRICE / 100);
    }
}
