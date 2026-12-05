// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Ownable} from "solady/auth/Ownable.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";

/// @title Treasury
/// @notice TacForge's community treasury. Every TacForge fee lands here (G15): 0% goes to creators and 0% to the team.
///         Its owner is a multisig with publicly named signers (docs/TREASURY.md). It has no power over any launch,
///         token or pool. It can only send its own balance (G7). Built on Tacit; not an official Tacit product.
contract Treasury is Ownable, ReentrancyGuardTransient {
    event Withdrawn(address indexed token, address indexed to, uint256 amount);

    error CannotRenounce();

    constructor(address owner_) {
        _initializeOwner(owner_);
    }

    /// @notice Send `amount` of `token` held by the Treasury to `to`. Every spend is published (docs/TREASURY.md).
    function withdraw(address token, address to, uint256 amount) external onlyOwner nonReentrant {
        SafeTransferLib.safeTransfer(token, to, amount);
        emit Withdrawn(token, to, amount);
    }

    /// @dev Renouncing would lock the community's funds forever. Ownership can still be transferred to a new multisig.
    function renounceOwnership() public payable override onlyOwner {
        revert CannotRenounce();
    }
}
