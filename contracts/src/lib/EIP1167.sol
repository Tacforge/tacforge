// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title EIP1167
/// @notice Deploys a canonical EIP-1167 minimal proxy ("clone"): 45 bytes of runtime code that forward every call to a
///         fixed implementation, whose address is part of the code itself. Nothing in a clone can change it.
///         Runtime: 363d3d373d3d3d363d73 <implementation> 5af43d82803e903d91602b57fd5bf3
///         (the standard EIP-1167 bytecode, the same layout OpenZeppelin's Clones library deploys).
library EIP1167 {
    error CloneFailed();

    function clone(address implementation) internal returns (address instance) {
        assembly ("memory-safe") {
            let m := mload(0x40)
            // 10 bytes of init code (3d602d80600a3d3981f3), then the 45-byte runtime with the address spliced in.
            mstore(m, 0x3d602d80600a3d3981f3363d3d373d3d3d363d73000000000000000000000000)
            mstore(add(m, 0x14), shl(0x60, implementation))
            mstore(add(m, 0x28), 0x5af43d82803e903d91602b57fd5bf30000000000000000000000000000000000)
            instance := create(0, m, 0x37)
        }
        if (instance == address(0)) revert CloneFailed();
    }
}
