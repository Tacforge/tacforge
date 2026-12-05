// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {IConfidentialRouter} from "./interfaces/ITacit.sol";

/// @title TacForgeActivator
/// @notice Runs a Tacit exit recipe through `ConfidentialRouter.activateExit` (ConfidentialRouter.sol:1060-1066) and
///         pays the recipe's TAC tip to whoever ran it. That lets a user with only private TAC mint or launch with no ETH:
///         Tacit's relay settles the TAC exit into the recipe's escrow, and any bot (TacForge's or anyone's) activates it.
///         Holds nothing between transactions. No owner. Built on Tacit; not an official Tacit product.
/// @dev    A recipe pays the tip by ending with an ExitCall {target: this, token: TAC, amount: tip, push: true,
///         data: creditTip(refundTo)}. Inside `activate`, the tip goes to the activator. If someone runs the recipe
///         straight through the router instead, `creditTip` sends the tip back to `refundTo` at once.
contract TacForgeActivator {
    using SafeTransferLib for address;

    IConfidentialRouter public immutable ROUTER;
    address public immutable TAC;

    /// Transient (EIP-1153). bytes32(uint256(keccak256("tacforge.activator.caller")) - 1)
    uint256 private constant _CALLER_SLOT = 0xeca3dba22ff52ab5ed55fafcd340827ae8f8e5e20d326d537cd90e9ab481e58f;
    /// Transient. bytes32(uint256(keccak256("tacforge.activator.tip")) - 1)
    uint256 private constant _TIP_SLOT = 0x7fa3d67d31b97bd9f4d3b5bb49f9b6635b0814306efa279a704b3a76570996a4;

    event Activated(address indexed activator, address indexed escrow, uint256 tip);
    event TipReturned(address indexed refundTo, uint256 amount);

    error Reentered();
    error BadConfig();
    error BadRefundAddress();

    constructor(address router, address tac) {
        if (router == address(0) || tac == address(0)) revert BadConfig();
        ROUTER = IConfidentialRouter(router);
        TAC = tac;
    }

    /// @notice Run `recipe` and receive its TAC tip.
    function activate(IConfidentialRouter.ExitRecipe calldata recipe) external returns (uint256 tip) {
        if (_tload(_CALLER_SLOT) != 0) revert Reentered();
        _tstore(_CALLER_SLOT, uint256(uint160(msg.sender)));
        ROUTER.activateExit(recipe);
        tip = _tload(_TIP_SLOT);
        _tstore(_TIP_SLOT, 0);
        _tstore(_CALLER_SLOT, 0);
        if (tip != 0) TAC.safeTransfer(msg.sender, tip);
        emit Activated(msg.sender, ROUTER.escrowAddressFor(recipe), tip);
    }

    /// @notice Called by a recipe right after it pushes its TAC tip here. Records the tip for the running `activate`,
    ///         or, outside one, returns it to `refundTo` straight away.
    function creditTip(address refundTo) external {
        uint256 pending = _tload(_TIP_SLOT);
        uint256 received = SafeTransferLib.balanceOf(TAC, address(this)) - pending;
        if (received == 0) return;
        if (_tload(_CALLER_SLOT) != 0) {
            _tstore(_TIP_SLOT, pending + received);
        } else {
            if (refundTo == address(0) || refundTo == address(this)) revert BadRefundAddress();
            TAC.safeTransfer(refundTo, received);
            emit TipReturned(refundTo, received);
        }
    }

    function _tload(uint256 slot) private view returns (uint256 v) {
        assembly ("memory-safe") {
            v := tload(slot)
        }
    }

    function _tstore(uint256 slot, uint256 v) private {
        assembly ("memory-safe") {
            tstore(slot, v)
        }
    }
}
