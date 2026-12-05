// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice The parts of Tacit's Ethereum contracts that TacForge calls. Signatures are copied from
///         ref/tacit (commit f8af997f): ConfidentialPool.sol, TacitPublicAmm.sol, ConfidentialRouter.sol.
///         TacForge is built on Tacit; it is not an official Tacit product.
///         Tacit's code: Copyright (c) 2026 ross, MIT License (github.com/z0r0z/tacit). See NOTICE.

/// ConfidentialPool (mainnet 0x000000000Ed1eabD231Be41d93b719056F7febFC).
interface IConfidentialPool {
    /// ConfidentialPool.sol:1180 — permissionless registration of an external ERC-20 (escrow asset).
    function registerWrappedAuto(address underlying, bytes32 crossChainLink) external returns (bytes32 assetId);

    /// ConfidentialPool.sol:553 — set once by `createNextGen`; non-zero means this generation is retired.
    function successor() external view returns (address);

    /// ConfidentialPool.sol:1237.
    function assets(bytes32 assetId)
        external
        view
        returns (bool registered, address underlying, uint256 unitScale, bytes32 crossChainLink, bool poolMinted, uint8 decimals);

    /// Public getter of `pools` (ReflectionLib.Pool).
    function pools(bytes32 poolId)
        external
        view
        returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares);

    /// ConfidentialPool.sol:1270 — pulls `amount` of the asset's underlying from msg.sender.
    function wrap(bytes32 assetId, uint256 amount, bytes32 commit) external payable;

    /// ConfidentialPool.sol:1325 — creates an empty pool slot.
    function createPair(bytes32 assetA, bytes32 assetB, uint32 feeBps, uint8 rcptPrefix, bytes32 rcptX, uint32 protocolFeeBps)
        external
        returns (bytes32 poolId);
}

/// TacitPublicAmm (mainnet 0x00000000E36C7EC997CC59DCda9E03673B448119).
interface ITacitPublicAmm {
    /// TacitPublicAmm.sol:105 — pulls both legs from msg.sender, credits public LP shares to `to`.
    function createPairAndAddLiquidityPublic(
        bytes32 assetA,
        bytes32 assetB,
        uint32 feeBps,
        uint256 amountA,
        uint256 amountB,
        uint256 minSharesOut,
        uint64 deadline,
        address to
    ) external payable returns (uint256 sharesMinted);

    /// TacitPublicAmm.sol:155.
    function removeLiquidityPublic(
        bytes32 assetA,
        bytes32 assetB,
        uint32 feeBps,
        uint256 shares,
        uint256 minAmountA,
        uint256 minAmountB,
        uint64 deadline,
        address to
    ) external returns (uint256 amountLo, uint256 amountHi);

    /// TacitPublicAmm.sol:171.
    function removeLiquidityPublicFrom(
        bytes32 assetA,
        bytes32 assetB,
        uint32 feeBps,
        uint256 shares,
        uint256 minAmountA,
        uint256 minAmountB,
        uint64 deadline,
        address owner,
        address to
    ) external returns (uint256 amountLo, uint256 amountHi);

    /// TacitPublicAmm.sol:195.
    function swapPublic(
        bytes32 assetIn,
        bytes32 assetOut,
        uint32 feeBps,
        uint256 amountIn,
        uint256 minAmountOut,
        uint64 deadline,
        address to
    ) external payable returns (uint256 amountOut);

    function lpOperator(address owner) external view returns (address);
}

/// ConfidentialRouter (mainnet 0x000000005dA3E3B73726af3c774Deeb9472D4992), ConfidentialRouter.sol:944-967.
interface IConfidentialRouter {
    struct ExitCall {
        address target;
        uint256 value;
        address token;
        uint256 amount;
        bool push;
        bytes data;
    }

    struct ExitRecipe {
        bytes32 exitedAsset;
        address feeAsset;
        address finalRecipient;
        uint64 deadline;
        uint256 nonce;
        ExitCall[] calls;
        address[] sweepTokens;
        uint256[] minOuts;
    }

    function escrowAddressFor(ExitRecipe calldata recipe) external view returns (address);

    /// ConfidentialRouter.sol:1060 — permissionless; runs the recipe's calls from its funded escrow.
    function activateExit(ExitRecipe calldata recipe) external;
}

/// EIP-2612 permit, as TAC (docs/TAC.md:150) and Solady ERC20 implement it.
interface IERC20Permit {
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s) external;
}
