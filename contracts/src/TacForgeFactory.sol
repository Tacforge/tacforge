// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";
import {EIP712} from "solady/utils/EIP712.sol";
import {SigCheck} from "./lib/SigCheck.sol";
import {EIP1167} from "./lib/EIP1167.sol";
import {TacForgeMint} from "./TacForgeMint.sol";
import {TacForgeToken} from "./TacForgeToken.sol";
import {IConfidentialPool, IERC20Permit} from "./interfaces/ITacit.sol";

/// @title TacForgeFactory (v0, capped)
/// @notice Creates TacForge launches. Every launch has the same fixed price, 0.25 TAC per mint plus a 1% fee
///         (TacForgeMint.PRICE), 1,050 mints of 10,000 tokens, so 262.5 TAC of mint price goes into each graduated pool,
///         opening at exactly the mint price. v0 is capped at
///         25 launches. The only fee the Treasury receives is the 20 TAC launch fee. No owner, no admin, no pause.
///         r10: each launch is two EIP-1167 clones (its mint contract and its token) of implementations deployed once,
///         created and initialised here in one transaction. Both implementations are fixed at construction, must name
///         this factory as the only initialiser, and must be locked; the constructor checks all of it.
///         TacForge is built on Tacit; it is a community project, not an official Tacit product.
contract TacForgeFactory is ReentrancyGuardTransient, EIP712 {
    using SafeTransferLib for address;

    uint256 public constant MAX_LAUNCHES = 25;
    uint256 public constant LAUNCH_FEE = 20e18; // 20 TAC, to the Treasury, not refundable
    uint256 public constant MAX_NAME_BYTES = 32;
    uint256 public constant MAX_SYMBOL_BYTES = 11;
    uint256 public constant MAX_URI_BYTES = 256;

    address public immutable TREASURY;
    address public immutable TAC;
    bytes32 public immutable TAC_ASSET_ID;
    address public immutable POOL;
    address public immutable PUBLIC_AMM;
    /// The launch-contract and token implementations every launch clones. Fixed forever.
    address public immutable MINT_IMPLEMENTATION;
    address public immutable TOKEN_IMPLEMENTATION;

    address[] public launches;
    mapping(address => bool) public isLaunch;
    mapping(address => mapping(uint256 => bool)) public nonceUsed;

    bytes32 public constant LAUNCH_PARAMS_TYPEHASH =
        keccak256("LaunchParams(string name,string symbol,string metadataURI)");
    bytes32 public constant LAUNCH_AUTH_TYPEHASH = keccak256(
        "LaunchAuth(address creator,LaunchParams params,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)"
        "LaunchParams(string name,string symbol,string metadataURI)"
    );

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
    }

    struct LaunchAuth {
        address creator;
        uint256 maxRelayerFee;
        uint256 nonce;
        uint256 deadline;
    }

    event NonceCancelled(address indexed signer, uint256 nonce);

    event LaunchCreated(
        address indexed mint,
        address indexed token,
        address indexed creator,
        bytes32 tokenAssetId,
        string name,
        string symbol,
        string metadataURI,
        uint256 deadline
    );

    error BadConfig();
    error LaunchCapReached();
    error BadName();
    error BadSymbol();
    error BadURI();
    error Expired();
    error NonceUsed();
    error FeeTooHigh();
    error BadSignature();

    constructor(
        address treasury,
        address tac,
        bytes32 tacAssetId,
        address pool,
        address publicAmm,
        address mintImplementation,
        address tokenImplementation
    ) {
        if (treasury == address(0) || tac == address(0) || pool == address(0) || publicAmm == address(0)) revert BadConfig();
        // The TAC asset id must name TAC in this pool (docs/TAC.md:135-139).
        (bool registered, address underlying,,,,) = IConfidentialPool(pool).assets(tacAssetId);
        if (!registered || underlying != tac) revert BadConfig();
        // The implementations must be wired to exactly these addresses, accept initialisation only from this factory,
        // and be locked themselves.
        TacForgeMint mi = TacForgeMint(mintImplementation);
        TacForgeToken ti = TacForgeToken(tokenImplementation);
        if (
            mi.FACTORY() != address(this) || mi.TAC() != tac || mi.TAC_ASSET_ID() != tacAssetId
                || address(mi.POOL()) != pool || address(mi.PUBLIC_AMM()) != publicAmm || !mi.initialized()
                || ti.FACTORY() != address(this) || ti.CONFIDENTIAL_POOL() != pool || !ti.initialized()
        ) revert BadConfig();
        TREASURY = treasury;
        TAC = tac;
        TAC_ASSET_ID = tacAssetId;
        POOL = pool;
        PUBLIC_AMM = publicAmm;
        MINT_IMPLEMENTATION = mintImplementation;
        TOKEN_IMPLEMENTATION = tokenImplementation;
    }

    function launchCount() external view returns (uint256) {
        return launches.length;
    }

    /// @notice Cancel a signed LaunchAuth before anyone relays it. Idempotent.
    function cancelNonce(uint256 nonce) external {
        nonceUsed[msg.sender][nonce] = true;
        emit NonceCancelled(msg.sender, nonce);
    }

    /// @notice Create a launch. The caller pays the 20 TAC launch fee to the Treasury.
    function createLaunch(LaunchParams calldata p) external nonReentrant returns (address mint, address token) {
        TAC.safeTransferFrom(msg.sender, TREASURY, LAUNCH_FEE);
        return _create(p, msg.sender);
    }

    /// @notice Gasless launch: anyone submits `a.creator`'s signed LaunchAuth and receives up to `maxRelayerFee` TAC from them.
    function createLaunchBySig(
        LaunchParams calldata p,
        LaunchAuth calldata a,
        bytes calldata signature,
        uint256 relayerFee,
        TacForgeMint.Permit calldata tacPermit
    ) external nonReentrant returns (address mint, address token) {
        if (block.timestamp > a.deadline) revert Expired();
        if (relayerFee > a.maxRelayerFee) revert FeeTooHigh();
        if (nonceUsed[a.creator][a.nonce]) revert NonceUsed();
        nonceUsed[a.creator][a.nonce] = true;
        bytes32 digest = launchDigest(p, a);
        if (!SigCheck.isValid(a.creator, digest, signature)) revert BadSignature();
        if (tacPermit.deadline != 0) {
            try IERC20Permit(TAC).permit(
                a.creator, address(this), tacPermit.value, tacPermit.deadline, tacPermit.v, tacPermit.r, tacPermit.s
            ) {} catch {}
        }
        TAC.safeTransferFrom(a.creator, TREASURY, LAUNCH_FEE);
        if (relayerFee != 0) TAC.safeTransferFrom(a.creator, msg.sender, relayerFee);
        return _create(p, a.creator);
    }

    /// @notice The EIP-712 digest a creator signs for `createLaunchBySig`.
    function launchDigest(LaunchParams calldata p, LaunchAuth calldata a) public view returns (bytes32) {
        bytes32 paramsHash = keccak256(
            abi.encode(
                LAUNCH_PARAMS_TYPEHASH,
                keccak256(bytes(p.name)),
                keccak256(bytes(p.symbol)),
                keccak256(bytes(p.metadataURI))
            )
        );
        return _hashTypedData(_launchStructHash(paramsHash, a));
    }

    function _launchStructHash(bytes32 paramsHash, LaunchAuth calldata a) internal pure returns (bytes32) {
        return keccak256(abi.encode(LAUNCH_AUTH_TYPEHASH, a.creator, paramsHash, a.maxRelayerFee, a.nonce, a.deadline));
    }

    function _create(LaunchParams calldata p, address creator) internal returns (address mint, address token) {
        if (launches.length >= MAX_LAUNCHES) revert LaunchCapReached();
        uint256 nameLen = bytes(p.name).length;
        if (nameLen == 0 || nameLen > MAX_NAME_BYTES || isReservedName(p.name)) revert BadName();
        uint256 symbolLen = bytes(p.symbol).length;
        if (symbolLen == 0 || symbolLen > MAX_SYMBOL_BYTES || isReservedSymbol(p.symbol)) revert BadSymbol();
        if (bytes(p.metadataURI).length > MAX_URI_BYTES) revert BadURI();

        // Two clones, initialised here, in this transaction, before anyone else can call them. The token mints its whole
        // supply to the launch (G1); the launch checks that before recording it.
        mint = EIP1167.clone(MINT_IMPLEMENTATION);
        token = EIP1167.clone(TOKEN_IMPLEMENTATION);
        TacForgeToken(token).initialize(p.name, p.symbol, mint);
        TacForgeMint m = TacForgeMint(mint);
        m.initialize(TacForgeToken(token), creator, p.metadataURI);
        launches.push(mint);
        isLaunch[mint] = true;
        _emitCreated(m, creator, p);
    }

    function _emitCreated(TacForgeMint m, address creator, LaunchParams calldata p) internal {
        emit LaunchCreated(
            address(m), address(m.TOKEN()), creator, m.TOKEN_ASSET_ID(), p.name, p.symbol, p.metadataURI, m.DEADLINE()
        );
    }

    /// @notice Names no launch may use, so none can pass itself off as Tacit or as TacForge. Fixed list, no admin:
    ///         exactly "Tacit Token" (every Tacit canonical token's name, docs/TAC.md:139), or anything containing
    ///         "TacForge" or "Official". Letter case is ignored throughout.
    function isReservedName(string memory name) public pure returns (bool) {
        bytes memory n = _lower(bytes(name));
        return keccak256(n) == keccak256("tacit token") || _contains(n, "tacforge") || _contains(n, "official");
    }

    /// @notice Tickers no launch may use: "TAC" (Tacit's token), in any letter case. Fixed list, no admin.
    function isReservedSymbol(string memory symbol) public pure returns (bool) {
        return keccak256(_lower(bytes(symbol))) == keccak256("tac");
    }

    function _lower(bytes memory s) internal pure returns (bytes memory out) {
        out = new bytes(s.length);
        for (uint256 i; i < s.length; ++i) {
            bytes1 c = s[i];
            out[i] = (c >= 0x41 && c <= 0x5A) ? bytes1(uint8(c) + 32) : c;
        }
    }

    function _contains(bytes memory hay, bytes memory needle) internal pure returns (bool) {
        if (needle.length > hay.length) return false;
        for (uint256 i; i <= hay.length - needle.length; ++i) {
            uint256 j;
            while (j < needle.length && hay[i + j] == needle[j]) ++j;
            if (j == needle.length) return true;
        }
        return false;
    }

    function _domainNameAndVersion() internal pure override returns (string memory, string memory) {
        return ("TacForgeFactory", "1");
    }
}
