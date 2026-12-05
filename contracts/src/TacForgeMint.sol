// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";
import {EIP712} from "solady/utils/EIP712.sol";
import {SigCheck} from "./lib/SigCheck.sol";
import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {TacForgeToken} from "./TacForgeToken.sol";
import {IConfidentialPool, ITacitPublicAmm, IERC20Permit} from "./interfaces/ITacit.sol";

/// @title TacForgeMint
/// @notice One launch: a fixed-size fair mint priced in TAC. When the last mint lands, it graduates in the same
///         transaction into Tacit's confidential AMM, with that liquidity locked here forever. If a launch fails, it refunds.
///         TacForge is built on Tacit; it is a community project, not an official Tacit product.
/// @dev    No owner, no admin, no upgrade (G3). Every launch has the same fixed price.
///         r10: deployed once as an implementation; each launch is an EIP-1167 clone of it, created and initialised by
///         the factory in one transaction. Values shared by every launch (TAC, Tacit's pool and AMM, the factory) are
///         immutables in the implementation's code; per-launch values are written once by `initialize` and never again.
///         A clone's implementation address is fixed in its 45 bytes of code, so no one can upgrade or repoint it. The
///         implementation is locked in its constructor, so nobody can initialise it directly.
///         `CREATOR` is recorded for display only and has no power and no fee. The 1% mint fees stay here until
///         graduation, then all of them are paid as the GRADUATION_BOUNTY to whoever sends the graduating mint, and the
///         mint price goes into the pool (G15: no individual receives fees, except that bounty, which pays for
///         graduation gas; the Treasury receives only the factory's launch fee). This contract has no function that removes, shields or delegates its LP
///         shares (G6), and it doesn't implement EIP-1271 (G11).
contract TacForgeMint is ReentrancyGuardTransient, EIP712 {
    using SafeTransferLib for address;

    /*──────────────────────────────── constants (docs/SPEC.md §2) ────────────────────────────────*/

    uint256 public constant MINT_SIZE = 10_000e18; // tokens per mint (G8)
    uint256 public constant MINTS = 1050; // 10,500,000 / 10,000 (50/50 split)
    uint256 public constant RESERVE = 10_500_000e18; // tokens seeded into the AMM at graduation
    uint256 public constant MINT_DURATION = 7 days;
    uint32 public constant POOL_FEE_BPS = 30; // the AMM fee tier; Tacit's farm pools use it (docs/FARMS.md:41)
    uint256 public constant MINIMUM_LIQUIDITY = 1000; // ConfidentialPool.sol:150, locked by the pool itself
    uint256 public constant UNIT_SCALE = 1e10; // 18-decimal token / 8-decimal pool units (TAC and this token)
    /// Every launch: 0.25 TAC per mint plus a 1% fee (0.0025 TAC), so 0.2525 TAC in total. At most 262.5 TAC of
    /// mint price per launch, all of it into the pool. Both are multiples of UNIT_SCALE, so every pool amount is 1e10-aligned.
    uint256 public constant PRICE = 0.25e18;
    uint256 public constant FEE = PRICE / 100;
    /// All the mint fees (1,050 × 0.0025 = 2.625 TAC), paid to whoever sends the graduating (last) mint, which carries
    /// the graduation gas. At Tacit's TAC/ETH pool price (~1,094 TAC per ETH, 2026-12-04) it covers that extra gas up to
    /// the threshold in docs/SPEC.md §2.4. Being last is worth more than the gas at normal prices, so the last mint is
    /// raced for (docs/SECURITY.md §8, L-1); it moves no one else's money.
    uint256 public constant GRADUATION_BOUNTY = FEE * MINTS;
    /// G16: if graduation fails after a sell-out, anyone may retry it for this long; after that, refunds open.
    uint256 public constant GRADUATION_RETRY_WINDOW = 7 days;
    /// G16: a graduation attempt needs at least this much gas left, so no caller (and no wallet's gas estimate) can make
    /// it fail by starving it of gas. r10: sized for Glamsterdam (EIP-8037), where creating the pool's state makes a
    /// graduation cost about 1.83M gas (measured on Sepolia, docs/GAS.md); under today's rules it is about 0.38M.
    /// 63/64 of this floor covers the Glamsterdam figure with about 35% to spare. A wallet's estimate for the last mint
    /// therefore lands above the floor, so the mint it sends graduates.
    uint256 public constant GRADUATION_MIN_GAS = 2_500_000;

    /*──────────────── immutables: the same for every launch, in the implementation's code ────────────────*/

    address public immutable TAC;
    bytes32 public immutable TAC_ASSET_ID;
    IConfidentialPool public immutable POOL;
    ITacitPublicAmm public immutable PUBLIC_AMM;
    /// The TacForge factory: the only address that may initialise a clone.
    address public immutable FACTORY;

    /*──────────────── per launch: written once by `initialize`, never changed (names kept for the ABI) ────────────────*/

    // forge-lint: disable-start(mixed-case-variable)
    TacForgeToken public TOKEN;
    uint64 public DEADLINE;
    /// One-way: set by `initialize` on a clone, and in the constructor on the implementation (which locks it).
    bool public initialized;
    address public CREATOR;
    bytes32 public TOKEN_ASSET_ID;
    // forge-lint: disable-end(mixed-case-variable)

    /*──────────────────────────────── state ────────────────────────────────*/

    string public metadataURI;
    uint256 public minted; // mints so far (≤ MINTS)
    bool public graduated; // one-way
    bool public refunding; // one-way
    uint256 public soldOutAt; // when the last mint landed; 0 until then (G16)
    uint256 public lpShares; // LP shares credited to this contract at graduation, held forever
    mapping(address => mapping(uint256 => bool)) public nonceUsed;

    /// Transient slot for "this launch has minted in this transaction" (EIP-1153). It resets every transaction.
    /// bytes32(uint256(keccak256("tacforge.mint.mintedThisTx")) - 1)
    uint256 private constant _MINTED_THIS_TX_SLOT = 0x900f54528fd6065503fe50d46c4d24c8dd091ada1455f258ec2741a91b9373dc;

    bytes32 public constant MINT_AUTH_TYPEHASH =
        keccak256("MintAuth(address payer,address to,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)");
    bytes32 public constant REFUND_AUTH_TYPEHASH =
        keccak256("RefundAuth(address holder,uint256 amount,uint256 maxRelayerFee,uint256 nonce,uint256 deadline)");


    /// A signed, gasless mint: `payer` pays PRICE + FEE (0.2525 TAC) plus at most `maxRelayerFee` TAC to whoever submits it.
    struct MintAuth {
        address payer;
        address to;
        uint256 maxRelayerFee;
        uint256 nonce;
        uint256 deadline;
    }

    /// A signed, gasless refund: `holder` returns `amount` tokens. The relayer's fee (at most `maxRelayerFee`) comes out of the payout.
    struct RefundAuth {
        address holder;
        uint256 amount;
        uint256 maxRelayerFee;
        uint256 nonce;
        uint256 deadline;
    }

    /// An EIP-2612 permit to try before pulling. `deadline == 0` means "no permit; use the existing allowance".
    struct Permit {
        uint256 value;
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    event Minted(uint256 indexed mintNumber, address indexed to, address indexed payer);
    /// `tacToPool` = PRICE × MINTS = 262.5 TAC against RESERVE = 10,500,000 tokens: exactly the mint price.
    event Graduated(bytes32 indexed poolId, uint256 lpShares, uint256 tokensToPool, uint256 tacToPool);
    event GraduationBountyPaid(address indexed to, uint256 amount);
    event NonceCancelled(address indexed signer, uint256 nonce);
    event RefundsOpened(bool deadlinePassed, bool poolRetired, bool graduationFailed);
    /// G16: the launch sold out, but creating the pool reverted. Funds stay in escrow; anyone can `retryGraduation`.
    event GraduationPending(bytes32 indexed poolId, uint256 retryUntil, bytes reason);
    event Refunded(address indexed holder, address indexed recipient, uint256 tokens, uint256 tac);

    error BadConfig();
    error OnlyFactory();
    error AlreadyInitialized();
    error AlreadyGraduated();
    error RefundsOpen();
    error MintClosed();
    error PoolRetired();
    error OneMintPerTransaction();
    error BadRecipient();
    error NotFailed();
    error RefundsNotOpen();
    error ZeroAmount();
    error Expired();
    error NonceUsed();
    error FeeTooHigh();
    error BadSignature();
    error GraduationNotPending();
    error SoldOut();
    error NotEnoughGasForGraduation();
    error OnlySelf();

    /// @dev The implementation. Locks itself: `initialized` is true in its own storage, so `initialize` always reverts on it.
    constructor(address factory, address tac, bytes32 tacAssetId, address pool, address publicAmm) {
        if (factory == address(0) || tac == address(0) || pool == address(0) || publicAmm == address(0)) revert BadConfig();
        FACTORY = factory;
        TAC = tac;
        TAC_ASSET_ID = tacAssetId;
        POOL = IConfidentialPool(pool);
        PUBLIC_AMM = ITacitPublicAmm(publicAmm);
        initialized = true;
    }

    /// @notice Called once per clone, by the factory, in the transaction that creates it. `token` must be this launch's
    ///         token clone, already initialised with its whole supply here and this contract as its MINT (G1).
    function initialize(TacForgeToken token, address creator, string calldata metadataURI_) external {
        if (msg.sender != FACTORY) revert OnlyFactory();
        if (initialized) revert AlreadyInitialized();
        if (token.MINT() != address(this) || token.balanceOf(address(this)) != token.TOTAL_SUPPLY()) revert BadConfig();
        initialized = true;
        TOKEN = token;
        DEADLINE = uint64(block.timestamp + MINT_DURATION);
        CREATOR = creator;
        if (bytes(metadataURI_).length != 0) metadataURI = metadataURI_;
        // Permissionless escrow-asset registration (ConfidentialPool.sol:1180-1190). It needs no transfer, so G10 isn't touched.
        TOKEN_ASSET_ID = POOL.registerWrappedAuto(address(token), bytes32(0));
    }

    /// @notice The TOKEN/TAC pool this launch graduates into (ConfidentialPool.sol:1381-1389).
    // forge-lint: disable-next-line(mixed-case-function)
    function POOL_ID() public view returns (bytes32) {
        (bytes32 lo, bytes32 hi) = TOKEN_ASSET_ID < TAC_ASSET_ID ? (TOKEN_ASSET_ID, TAC_ASSET_ID) : (TAC_ASSET_ID, TOKEN_ASSET_ID);
        return keccak256(abi.encode(lo, hi, POOL_FEE_BPS));
    }

    /*──────────────────────────────── mint ────────────────────────────────*/

    /// @notice Mint exactly 10,000 tokens to `to` for PRICE + FEE TAC, pulled from the caller. One per launch per transaction.
    function mint(address to) external nonReentrant {
        _mintOne(msg.sender, to, msg.sender);
    }

    /// @notice Gasless mint: anyone submits `payer`'s signed MintAuth and receives up to `maxRelayerFee` TAC from `payer`.
    function mintBySig(MintAuth calldata a, bytes calldata signature, uint256 relayerFee, Permit calldata tacPermit)
        external
        nonReentrant
    {
        if (block.timestamp > a.deadline) revert Expired();
        if (relayerFee > a.maxRelayerFee) revert FeeTooHigh();
        _useNonce(a.payer, a.nonce);
        if (!SigCheck.isValid(a.payer, mintDigest(a), signature)) revert BadSignature();
        _tryPermit(TAC, a.payer, tacPermit);
        if (relayerFee != 0) TAC.safeTransferFrom(a.payer, msg.sender, relayerFee);
        // The graduation bounty pays for graduation gas, so it goes to whoever sends this transaction (the relayer).
        _mintOne(a.payer, a.to, msg.sender);
    }

    /// @param gasPayer Receives the graduation bounty if this is the 1,050th mint: the account that sent the transaction.
    ///        For `mint` called by a Tacit router escrow, that is the escrow, which sweeps it to the recipe's user.
    function _mintOne(address payer, address to, address gasPayer) internal {
        _checkMintOpen();
        if (to == address(0) || to == address(this) || to == address(POOL)) revert BadRecipient();
        _oneMintPerTransaction();

        TAC.safeTransferFrom(payer, address(this), PRICE + FEE);
        uint256 n = ++minted;
        address(TOKEN).safeTransfer(to, MINT_SIZE);
        emit Minted(n, to, payer);

        if (n == MINTS) {
            soldOutAt = block.timestamp;
            _tryGraduate(gasPayer);
        }
    }

    function _checkMintOpen() internal view {
        if (graduated) revert AlreadyGraduated();
        if (soldOutAt != 0) revert SoldOut(); // G4: covers a pending graduation (G16), where `graduated` is still false
        if (refunding) revert RefundsOpen();
        if (block.timestamp > DEADLINE) revert MintClosed();
        if (POOL.successor() != address(0)) revert PoolRetired();
    }

    function _oneMintPerTransaction() internal {
        uint256 slot = _MINTED_THIS_TX_SLOT;
        bool already;
        assembly ("memory-safe") {
            already := tload(slot)
            tstore(slot, 1)
        }
        if (already) revert OneMintPerTransaction();
    }

    /*──────────────────────────────── graduation (G5, G6, G10, G14) ────────────────────────────────*/

    /// @notice True after a sell-out whose graduation hasn't succeeded yet and before refunds open (G16).
    function graduationPending() public view returns (bool) {
        return soldOutAt != 0 && !graduated && !refunding;
    }

    /// @notice G16: retry a graduation that failed when the launch sold out. Anyone may call it, until refunds open
    ///         (GRADUATION_RETRY_WINDOW after the sell-out, or Tacit retiring its pool). On success the caller, who
    ///         paid for this graduation, receives the GRADUATION_BOUNTY. On failure nothing moves.
    function retryGraduation() external nonReentrant returns (bool success) {
        if (!graduationPending() || block.timestamp > soldOutAt + GRADUATION_RETRY_WINDOW) revert GraduationNotPending();
        success = _tryGraduate(msg.sender);
    }

    /// @dev Attempts graduation in a self-call, so that if the pool creation reverts for any reason, every effect of
    ///      the attempt (the `graduated` flag, the token unlock, the approvals) is rolled back and the calling mint or
    ///      retry still succeeds. The bounty is paid only after a successful attempt, to `bountyTo`.
    function _tryGraduate(address bountyTo) internal returns (bool success) {
        if (gasleft() < GRADUATION_MIN_GAS) revert NotEnoughGasForGraduation();
        try this.graduateSelf() returns (uint256 shares) {
            TAC.safeTransfer(bountyTo, GRADUATION_BOUNTY);
            emit GraduationBountyPaid(bountyTo, GRADUATION_BOUNTY);
            emit Graduated(POOL_ID(), shares, RESERVE, PRICE * MINTS);
            success = true;
        } catch (bytes memory reason) {
            emit GraduationPending(POOL_ID(), soldOutAt + GRADUATION_RETRY_WINDOW, reason);
        }
    }

    /// @dev Graduation itself (G5, G6, G10, G14). Callable only by this contract, from `_tryGraduate`. Unlocks the token
    ///      and founds the TOKEN/TAC pool through Tacit's public AMM with this contract as the LP owner, holding the
    ///      shares forever. The mint price goes into the pool; the fees stay here for the bounty.
    function graduateSelf() external returns (uint256 shares) {
        if (msg.sender != address(this)) revert OnlySelf();
        graduated = true;
        TOKEN.unlock();

        uint256 tacToPool = PRICE * MINTS;
        address(TOKEN).safeApprove(address(PUBLIC_AMM), RESERVE);
        TAC.safeApprove(address(PUBLIC_AMM), tacToPool);

        // A founding add mints isqrt(vToken · vTac) shares and locks MINIMUM_LIQUIDITY of them (ReflectionLib.sol:650-654).
        // Tacit treats `expected` as a minimum (sharesMinted >= minSharesOut). G10 means no one can fund this pair before
        // graduation, so the add is the founding one and the pool opens at exactly tacToPool / RESERVE.
        // floor(sqrt(R·T) / 1e10) == floor(sqrt((R/1e10)·(T/1e10))), and both amounts are exact multiples of 1e10.
        uint256 expected = FixedPointMathLib.sqrt(RESERVE * tacToPool) / UNIT_SCALE - MINIMUM_LIQUIDITY;
        shares = PUBLIC_AMM.createPairAndAddLiquidityPublic(
            TOKEN_ASSET_ID, TAC_ASSET_ID, POOL_FEE_BPS, RESERVE, tacToPool, expected, 0, address(this)
        );
        lpShares = shares;
    }

    /*──────────────────────────────── refunds (G13) ────────────────────────────────*/

    /// @notice Cancel a signed MintAuth or RefundAuth (mint and refund share one nonce space) before anyone relays it.
    ///         Idempotent. A signer with no ETH can instead sign with a short deadline and let it expire.
    function cancelNonce(uint256 nonce) external {
        nonceUsed[msg.sender][nonce] = true;
        emit NonceCancelled(msg.sender, nonce);
    }

    /// @notice Open refund mode. Anyone can call it once the deadline has passed without a mint-out, once a sell-out
    ///         has failed to graduate for GRADUATION_RETRY_WINDOW (G16), or once Tacit's pool has been retired before
    ///         graduation. It can't be undone. `refund` also opens it automatically.
    function openRefunds() external nonReentrant {
        _openRefunds();
    }

    /// @notice Return `amount` tokens (approved to this contract) for amount × (PRICE + FEE) / 10,000 TAC, rounded down.
    function refund(uint256 amount) external nonReentrant returns (uint256 tacOut) {
        tacOut = _refund(msg.sender, amount);
        TAC.safeTransfer(msg.sender, tacOut);
        emit Refunded(msg.sender, msg.sender, amount, tacOut);
    }

    /// @notice Gasless refund: anyone submits `holder`'s signed RefundAuth. The relayer's fee comes out of the payout.
    function refundBySig(RefundAuth calldata a, bytes calldata signature, uint256 relayerFee, Permit calldata tokenPermit)
        external
        nonReentrant
        returns (uint256 tacOut)
    {
        if (block.timestamp > a.deadline) revert Expired();
        if (relayerFee > a.maxRelayerFee) revert FeeTooHigh();
        _useNonce(a.holder, a.nonce);
        if (!SigCheck.isValid(a.holder, refundDigest(a), signature)) revert BadSignature();
        _tryPermit(address(TOKEN), a.holder, tokenPermit);
        tacOut = _refund(a.holder, a.amount);
        if (relayerFee > tacOut) revert FeeTooHigh();
        if (relayerFee != 0) TAC.safeTransfer(msg.sender, relayerFee);
        TAC.safeTransfer(a.holder, tacOut - relayerFee);
        emit Refunded(a.holder, a.holder, a.amount, tacOut);
    }

    /// @notice TAC paid out for returning `amount` tokens.
    function refundQuote(uint256 amount) public view returns (uint256) {
        return FixedPointMathLib.mulDiv(amount, PRICE + FEE, MINT_SIZE);
    }

    /// @notice Whether refunds are open, or can be opened now: the deadline passed without a sell-out, a sell-out
    ///         failed to graduate for GRADUATION_RETRY_WINDOW (G16), or Tacit retired its pool before graduation.
    function refundable() public view returns (bool) {
        if (graduated) return false;
        if (refunding) return true;
        (bool deadlinePassed, bool graduationFailed, bool retired) = _failure();
        return deadlinePassed || graduationFailed || retired;
    }

    function _failure() internal view returns (bool deadlinePassed, bool graduationFailed, bool retired) {
        bool soldOut = soldOutAt != 0;
        deadlinePassed = !soldOut && block.timestamp > DEADLINE;
        graduationFailed = soldOut && block.timestamp > soldOutAt + GRADUATION_RETRY_WINDOW;
        retired = POOL.successor() != address(0);
    }

    function _refund(address holder, uint256 amount) internal returns (uint256 tacOut) {
        if (amount == 0) revert ZeroAmount();
        if (!refunding) _openRefunds();
        tacOut = refundQuote(amount);
        address(TOKEN).safeTransferFrom(holder, address(this), amount); // G14 allows transfers to MINT
    }

    function _openRefunds() internal {
        if (graduated) revert AlreadyGraduated();
        if (refunding) revert RefundsOpen();
        (bool deadlinePassed, bool graduationFailed, bool retired) = _failure();
        if (!deadlinePassed && !graduationFailed && !retired) revert NotFailed();
        refunding = true;
        emit RefundsOpened(deadlinePassed, retired, graduationFailed);
    }

    /*──────────────────────────────── signing helpers (for wallets, the web app and agents) ────────────────*/

    /// @notice The EIP-712 digest a payer signs for `mintBySig`.
    function mintDigest(MintAuth calldata a) public view returns (bytes32) {
        return _hashTypedData(keccak256(abi.encode(MINT_AUTH_TYPEHASH, a.payer, a.to, a.maxRelayerFee, a.nonce, a.deadline)));
    }

    /// @notice The EIP-712 digest a holder signs for `refundBySig`.
    function refundDigest(RefundAuth calldata a) public view returns (bytes32) {
        return _hashTypedData(
            keccak256(abi.encode(REFUND_AUTH_TYPEHASH, a.holder, a.amount, a.maxRelayerFee, a.nonce, a.deadline))
        );
    }

    /*──────────────────────────────── helpers ────────────────────────────────*/

    function _useNonce(address signer, uint256 nonce) internal {
        if (nonceUsed[signer][nonce]) revert NonceUsed();
        nonceUsed[signer][nonce] = true;
    }

    /// @dev Permits are tried, not required: a front-run permit leaves the allowance in place, and the pull still works.
    function _tryPermit(address token, address owner, Permit calldata p) internal {
        if (p.deadline == 0) return;
        try IERC20Permit(token).permit(owner, address(this), p.value, p.deadline, p.v, p.r, p.s) {} catch {}
    }

    function _domainNameAndVersion() internal pure override returns (string memory, string memory) {
        return ("TacForgeMint", "1");
    }
}
