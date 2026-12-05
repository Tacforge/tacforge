// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {Treasury} from "../src/Treasury.sol";
import {MockTAC, MockPool, MockPublicAmm} from "./mocks/Mocks.sol";
import {TestDeploy} from "./TestDeploy.sol";

/// Shared setup: mock Tacit (TAC, pool, public AMM), a Treasury owned by a "multisig", and a v0 factory.
abstract contract Base is Test {
    MockTAC internal tac;
    MockPool internal pool;
    MockPublicAmm internal amm;
    Treasury internal treasury;
    TacForgeFactory internal factory;

    bytes32 internal constant TAC_ID = keccak256("TAC asset id");
    uint256 internal constant PRICE = 0.25e18; // fixed for every launch (TacForgeMint.PRICE)
    uint256 internal constant MINT_SIZE = 10_000e18;
    uint256 internal constant MINTS = 1050;

    address internal multisig = makeAddr("multisig");
    address internal creator = makeAddr("creator");
    address internal relayer = makeAddr("relayer");

    function setUp() public virtual {
        tac = new MockTAC();
        pool = new MockPool();
        amm = new MockPublicAmm(pool);
        pool.setPublicAmm(address(amm));
        pool.registerAsset(TAC_ID, address(tac), 1e10);
        treasury = new Treasury(multisig);
        factory = TestDeploy.factory(address(treasury), address(tac), TAC_ID, address(pool), address(amm));
    }

    function _params() internal pure returns (TacForgeFactory.LaunchParams memory) {
        return TacForgeFactory.LaunchParams({name: "Forge Test", symbol: "FRG", metadataURI: "ipfs://meta"});
    }

    function _launch() internal returns (TacForgeMint m, TacForgeToken t) {
        uint256 fee = factory.LAUNCH_FEE();
        tac.mint(creator, fee);
        vm.prank(creator);
        tac.approve(address(factory), fee);
        vm.prank(creator);
        (address ma, address ta) = factory.createLaunch(_params());
        m = TacForgeMint(ma);
        t = TacForgeToken(ta);
    }

    function _minter(uint256 i) internal pure returns (address) {
        return address(uint160(0xA11CE0000 + i));
    }

    /// Fund `who` with exactly one mint's cost and mint once, in its own transaction.
    function _mintAs(TacForgeMint m, address who) internal {
        uint256 cost = m.PRICE() + m.FEE(); // read before any prank
        tac.mint(who, cost);
        vm.prank(who);
        tac.approve(address(m), cost);
        vm.prank(who);
        m.mint(who);
    }

    /// `n` mints, from minters `start` … `start + n - 1`.
    function _mintMany(TacForgeMint m, uint256 start, uint256 n) internal {
        for (uint256 i; i < n; ++i) {
            _mintAs(m, _minter(start + i));
        }
    }

    function _poolState(TacForgeMint m)
        internal
        view
        returns (uint256 tokenReserve, uint256 tacReserve, uint256 totalShares)
    {
        (bool init, bytes32 a,, uint256 rA, uint256 rB,, uint256 total) = pool.pools(m.POOL_ID());
        require(init, "pool not init");
        (tokenReserve, tacReserve) = a == m.TOKEN_ASSET_ID() ? (rA, rB) : (rB, rA);
        totalShares = total;
    }

    /// True if `code` executes opcode `op` anywhere outside PUSH data and the CBOR metadata tail.
    function _hasOpcode(bytes memory code, uint8 op) internal pure returns (bool) {
        uint256 len = code.length;
        if (len >= 2) {
            uint256 metaLen = (uint256(uint8(code[len - 2])) << 8) | uint256(uint8(code[len - 1]));
            if (metaLen + 2 <= len) len -= metaLen + 2;
        }
        for (uint256 i; i < len; ++i) {
            uint8 c = uint8(code[i]);
            if (c == op) return true;
            if (c >= 0x60 && c <= 0x7f) i += c - 0x5f;
        }
        return false;
    }

    /// True if any TacForge source file contains `needle` (outside nothing: comments count too, which is stricter).
    function _sourcesContain(string memory needle) internal view returns (bool) {
        string[7] memory files = [
            "src/TacForgeFactory.sol",
            "src/TacForgeMint.sol",
            "src/TacForgeToken.sol",
            "src/TacForgeActivator.sol",
            "src/Treasury.sol",
            "src/interfaces/ITacit.sol",
            "src/lib/EIP1167.sol"
        ];
        for (uint256 i; i < files.length; ++i) {
            if (_contains(bytes(vm.readFile(files[i])), bytes(needle))) return true;
        }
        return false;
    }

    function _contains(bytes memory hay, bytes memory needle) internal pure returns (bool) {
        if (needle.length > hay.length) return false;
        for (uint256 i; i <= hay.length - needle.length; ++i) {
            bool hit = true;
            for (uint256 j; j < needle.length; ++j) {
                if (hay[i + j] != needle[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit) return true;
        }
        return false;
    }

    function _eip712Digest(address verifying, bytes32 structHash) internal view returns (bytes32) {
        (, string memory name, string memory version, uint256 chainId, address vc,,) = TacForgeMint(verifying).eip712Domain();
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                chainId,
                vc
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    function _permitSig(address token, uint256 pk, address spender, uint256 value, uint256 deadline)
        internal
        view
        returns (TacForgeMint.Permit memory p)
    {
        address owner = vm.addr(pk);
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                owner,
                spender,
                value,
                MockTAC(token).nonces(owner),
                deadline
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", MockTAC(token).DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        p = TacForgeMint.Permit({value: value, deadline: deadline, v: v, r: r, s: s});
    }

    function _noPermit() internal pure returns (TacForgeMint.Permit memory p) {}
}
