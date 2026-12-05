// SPDX-License-Identifier: MIT
// Test stand-ins for Tacit's contracts. Some lines are adapted from Tacit (github.com/z0r0z/tacit, commit f8af997f):
// Copyright (c) 2026 ross, MIT License. See NOTICE.
pragma solidity 0.8.30;

import {ERC20} from "solady/tokens/ERC20.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {IConfidentialRouter} from "../../src/interfaces/ITacit.sol";

/// Stand-in for TAC: an 18-decimal ERC-20 with EIP-2612 permit, minted freely in tests.
contract MockTAC is ERC20 {
    function name() public pure override returns (string memory) {
        return "Tacit Token";
    }

    function symbol() public pure override returns (string memory) {
        return "TAC";
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// A TAC whose transfers call back into a target: used to prove the reentrancy guards hold.
contract ReentrantTAC is MockTAC {
    address public target;
    bytes public payload;
    bool public armed;
    bool public lastCallOk;
    bytes public lastRet;

    function arm(address t, bytes calldata p) external {
        target = t;
        payload = p;
        armed = true;
    }

    function _afterTokenTransfer(address, address, uint256) internal override {
        if (!armed) return;
        armed = false;
        (lastCallOk, lastRet) = target.call(payload);
    }
}

/// Stand-in for ConfidentialPool's registration, wrap, pool state and LP accounting, following the code at
/// ConfidentialPool.sol:1180-1190, 1270-1310, 1482-1503 and ReflectionLib.sol:594-654.
contract MockPool {
    using SafeTransferLib for address;

    struct Asset {
        bool registered;
        address underlying;
        uint256 unitScale;
    }

    struct Pool {
        bool init;
        bytes32 assetA;
        bytes32 assetB;
        uint256 reserveA;
        uint256 reserveB;
        uint32 feeBps;
        uint256 totalShares;
    }

    mapping(bytes32 => Asset) internal _assets;
    mapping(bytes32 => Pool) public pools;
    mapping(bytes32 => mapping(address => uint256)) public lpShares;
    address public successor;
    address public publicAmm;

    error NotRegistered();
    error AlreadyRegistered();
    error NotAuthorized();
    error InsufficientLiquidity();

    function setPublicAmm(address a) external {
        publicAmm = a;
    }

    function setSuccessor(address s) external {
        successor = s;
    }

    function registerAsset(bytes32 id, address underlying, uint256 unitScale) external {
        _assets[id] = Asset(true, underlying, unitScale);
    }

    function registerWrappedAuto(address underlying, bytes32) external returns (bytes32 assetId) {
        assetId = sha256(abi.encode(block.chainid, underlying));
        if (_assets[assetId].registered) revert AlreadyRegistered();
        uint8 d = ERC20(underlying).decimals();
        _assets[assetId] = Asset(true, underlying, 10 ** uint256(d - 8));
    }

    function assets(bytes32 id) external view returns (bool, address, uint256, bytes32, bool, uint8) {
        Asset memory a = _assets[id];
        return (a.registered, a.underlying, a.unitScale, bytes32(0), false, 18);
    }

    function wrap(bytes32 assetId, uint256 amount, bytes32) external payable {
        Asset memory a = _assets[assetId];
        if (!a.registered) revert NotRegistered();
        a.underlying.safeTransferFrom(msg.sender, address(this), amount);
    }

    function createPair(bytes32 a, bytes32 b, uint32 feeBps, uint8, bytes32, uint32) external returns (bytes32 poolId) {
        (bytes32 lo, bytes32 hi) = a < b ? (a, b) : (b, a);
        poolId = keccak256(abi.encode(lo, hi, feeBps));
        if (!pools[poolId].init) pools[poolId] = Pool(true, lo, hi, 0, 0, feeBps, 0);
    }

    /// Test hook: put reserves into a pool directly (what G10 prevents in the real pool).
    function forceSeed(bytes32 poolId, bytes32 lo, bytes32 hi, uint32 feeBps, uint256 rA, uint256 rB, uint256 shares) external {
        pools[poolId] = Pool(true, lo, hi, rA, rB, feeBps, shares);
    }

    function applyPublicAddLiquidity(
        bytes32 lo,
        bytes32 hi,
        uint32 feeBps,
        uint256 amtLo,
        uint256 amtHi,
        uint256 minted,
        uint256,
        uint256,
        address to
    ) external payable returns (uint256 sharesMinted) {
        if (msg.sender != publicAmm) revert NotAuthorized();
        _assets[lo].underlying.safeTransferFrom(msg.sender, address(this), amtLo);
        _assets[hi].underlying.safeTransferFrom(msg.sender, address(this), amtHi);
        bytes32 poolId = keccak256(abi.encode(lo, hi, feeBps));
        Pool storage p = pools[poolId];
        uint256 vLo = amtLo / _assets[lo].unitScale;
        uint256 vHi = amtHi / _assets[hi].unitScale;
        if (p.totalShares == 0) {
            if (minted <= 1000) revert InsufficientLiquidity();
            pools[poolId] = Pool(true, lo, hi, vLo, vHi, feeBps, minted);
            sharesMinted = minted - 1000;
        } else {
            p.reserveA += vLo;
            p.reserveB += vHi;
            p.totalShares += minted;
            sharesMinted = minted;
        }
        lpShares[poolId][to] += sharesMinted;
    }

    function applyPublicRemoveLiquidity(bytes32 a, bytes32 b, uint32 feeBps, uint256 shares, address owner, address)
        external
        returns (uint256, uint256)
    {
        if (msg.sender != publicAmm) revert NotAuthorized();
        (bytes32 lo, bytes32 hi) = a < b ? (a, b) : (b, a);
        bytes32 poolId = keccak256(abi.encode(lo, hi, feeBps));
        lpShares[poolId][owner] -= shares;
        return (0, 0);
    }
}

/// Stand-in for TacitPublicAmm's create-and-add and remove paths (TacitPublicAmm.sol:105-189, 245-253).
contract MockPublicAmm {
    using SafeTransferLib for address;

    MockPool public immutable POOL;
    mapping(address => address) public lpOperator;

    error SlippageExceeded();
    error InsufficientLiquidity();

    /// Test switch (G16): while set, pool creation reverts, like a paused or broken AMM.
    bool public failing;

    constructor(MockPool pool) {
        POOL = pool;
    }

    function setFailing(bool f) external {
        failing = f;
    }

    function createPairAndAddLiquidityPublic(
        bytes32 assetA,
        bytes32 assetB,
        uint32 feeBps,
        uint256 amountA,
        uint256 amountB,
        uint256 minSharesOut,
        uint64,
        address to
    ) external payable returns (uint256 sharesMinted) {
        require(!failing, "AMM paused");
        sharesMinted = assetA < assetB
            ? _add(assetA, assetB, feeBps, amountA, amountB, to)
            : _add(assetB, assetA, feeBps, amountB, amountA, to);
        if (sharesMinted < minSharesOut) revert SlippageExceeded();
    }

    function _add(bytes32 lo, bytes32 hi, uint32 feeBps, uint256 amtLo, uint256 amtHi, address to)
        internal
        returns (uint256)
    {
        uint256 minted = _quoteShares(lo, hi, feeBps, _pull(lo, amtLo), _pull(hi, amtHi));
        return POOL.applyPublicAddLiquidity(lo, hi, feeBps, amtLo, amtHi, minted, 0, 0, to);
    }

    function _pull(bytes32 asset, uint256 amt) internal returns (uint256 v) {
        (, address u, uint256 scale,,,) = POOL.assets(asset);
        u.safeTransferFrom(msg.sender, address(this), amt);
        u.safeApprove(address(POOL), amt);
        v = amt / scale;
    }

    function _quoteShares(bytes32 lo, bytes32 hi, uint32 feeBps, uint256 vLo, uint256 vHi) internal view returns (uint256) {
        (,,, uint256 rA, uint256 rB,, uint256 total) = POOL.pools(keccak256(abi.encode(lo, hi, feeBps)));
        if (total == 0) return FixedPointMathLib.sqrt(vLo * vHi);
        uint256 a = vLo * total / rA;
        uint256 b = vHi * total / rB;
        return a < b ? a : b;
    }

    function approveLpOperator(address operator) external {
        lpOperator[msg.sender] = operator;
    }

    function removeLiquidityPublicFrom(
        bytes32 assetA,
        bytes32 assetB,
        uint32 feeBps,
        uint256 shares,
        uint256,
        uint256,
        uint64,
        address owner,
        address to
    ) public returns (uint256, uint256) {
        if (owner != msg.sender && lpOperator[owner] != msg.sender) revert InsufficientLiquidity();
        return POOL.applyPublicRemoveLiquidity(assetA, assetB, feeBps, shares, owner, to);
    }
}

/// Stand-in for ConfidentialRouter.activateExit + ExitExecutor.run (ConfidentialRouter.sol:1060-1066, 1474-1506):
/// the escrow is this contract itself, funded by the test before activation.
contract MockRouter {
    using SafeTransferLib for address;

    function escrowAddressFor(IConfidentialRouter.ExitRecipe calldata) external view returns (address) {
        return address(this);
    }

    function activateExit(IConfidentialRouter.ExitRecipe calldata r) external {
        for (uint256 i; i < r.calls.length; ++i) {
            IConfidentialRouter.ExitCall calldata c = r.calls[i];
            if (c.token != address(0) && c.amount != 0) {
                if (c.push) c.token.safeTransfer(c.target, c.amount);
                else c.token.safeApprove(c.target, c.amount);
            }
            (bool ok, bytes memory ret) = c.target.call{value: c.value}(c.data);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
        for (uint256 i; i < r.sweepTokens.length; ++i) {
            address t = r.sweepTokens[i];
            uint256 bal = SafeTransferLib.balanceOf(t, address(this));
            if (bal != 0) t.safeTransfer(r.finalRecipient, bal);
        }
    }
}
