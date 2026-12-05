// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ECDSA} from "solady/utils/ECDSA.sol";
import {SignatureCheckerLib} from "solady/utils/SignatureCheckerLib.sol";

/// @notice Signature check for the gasless paths: a plain ECDSA signature from `signer` first, then ERC-1271 if `signer`
///         has code. Checking ECDSA first means an EOA with an EIP-7702 delegation can still sign with its own key
///         (Solady's `isValidSignatureNow` skips ECDSA whenever the signer has code). Signature malleability is harmless
///         here because every authorisation carries a single-use nonce.
library SigCheck {
    function isValid(address signer, bytes32 digest, bytes calldata signature) internal view returns (bool) {
        if (signer == address(0)) return false;
        if (ECDSA.tryRecoverCalldata(digest, signature) == signer) return true;
        return signer.code.length != 0 && SignatureCheckerLib.isValidERC1271SignatureNowCalldata(signer, digest, signature);
    }
}
