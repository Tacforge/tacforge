// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "solady/tokens/ERC20.sol";

/// @title TacForgeToken
/// @notice A TacForge launch token. TacForge is built on Tacit; it is a community project, not an official Tacit product.
/// @dev    r10: deployed once as an implementation; each launch's token is an EIP-1167 clone of it, created and
///         initialised by the factory in the launch's creation transaction. The clone's implementation address is fixed
///         in its own 45 bytes of code: nothing can upgrade or repoint it.
///         The implementation is locked in its constructor, so nobody can initialise it directly.
///         G1: exactly 21,000,000 tokens, minted once, in `initialize`, to the launch's mint contract. No mint, no burn,
///         no owner, no upgrade.
///         G14: until `unlocked`, a transfer must come from or go to `MINT` (a mint, or a return for a refund).
///         G10: until `unlocked`, nothing can be sent to Tacit's ConfidentialPool, which is the only way into the pool
///         (ReflectionLib.sol:456-475 pulls with transferFrom).
///         `unlocked` can only go from false to true, set by `MINT` during graduation. Nothing sets it back.
contract TacForgeToken is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 21_000_000e18;

    /// Tacit's ConfidentialPool, which this token can't be deposited into until graduation. Same for every launch.
    address public immutable CONFIDENTIAL_POOL;
    /// The only address that may initialise a clone: the TacForge factory.
    address public immutable FACTORY;

    /// The launch's mint contract, which holds the whole supply at birth. Set once, by `initialize`.
    // forge-lint: disable-next-line(mixed-case-variable)
    address public MINT;
    /// One-way switch: false during the mint phase, true forever after graduation.
    bool public unlocked;
    /// One-way: set by `initialize` on a clone, and in the constructor on the implementation (which locks it).
    bool public initialized;

    string private _name;
    string private _symbol;

    event Unlocked();

    error OnlyMint();
    error OnlyFactory();
    error AlreadyInitialized();
    error ZeroAddress();
    error TokensLockedUntilGraduation();
    error PrivateTransfersLockedUntilGraduation();

    /// @dev Locks the implementation: `initialized` is true in its own storage, so `initialize` always reverts on it.
    constructor(address confidentialPool, address factory) {
        if (confidentialPool == address(0) || factory == address(0)) revert ZeroAddress();
        CONFIDENTIAL_POOL = confidentialPool;
        FACTORY = factory;
        initialized = true;
    }

    /// @notice Called once per clone, by the factory, in the transaction that creates the clone.
    ///         Mints the whole supply to `mint_` (G1) and records it as MINT.
    function initialize(string calldata name_, string calldata symbol_, address mint_) external {
        if (msg.sender != FACTORY) revert OnlyFactory();
        if (initialized) revert AlreadyInitialized();
        if (mint_ == address(0)) revert ZeroAddress();
        initialized = true;
        MINT = mint_;
        _name = name_;
        _symbol = symbol_;
        _mint(mint_, TOTAL_SUPPLY);
    }

    function name() public view override returns (string memory) {
        return _name;
    }

    function symbol() public view override returns (string memory) {
        return _symbol;
    }

    /// @notice Lift the transfer lock for good. Only the mint contract can call it, and it does so once, at graduation.
    function unlock() external {
        if (msg.sender != MINT) revert OnlyMint();
        if (unlocked) return;
        unlocked = true;
        emit Unlocked();
    }

    /// @dev The mint-phase rules (G10, then G14). After `unlocked` this is a plain ERC-20.
    function _beforeTokenTransfer(address from, address to, uint256) internal view override {
        if (unlocked) return;
        if (to == CONFIDENTIAL_POOL) revert PrivateTransfersLockedUntilGraduation();
        if (from != MINT && to != MINT) revert TokensLockedUntilGraduation();
    }

    /// @dev No standing Permit2 allowance for holders (Solady's default is true). Approvals are explicit or EIP-2612.
    function _givePermit2InfiniteAllowance() internal pure override returns (bool) {
        return false;
    }
}
