# TacForge security notes (Phases 2–5)

TacForge is built on Tacit. It is a community project, not an official Tacit product. **v0 is AI-reviewed, not human-audited** (the owner's r5 decision, 2026-12-04). The AI reviews are this file's §5, §6 and §8, and the owner's own AI audit of `audit/flattened/`. No human auditor has reviewed the code.

- Contracts: `contracts/src/`, Solidity 0.8.30, Solady v0.1.26, Foundry 1.5.1.
- Raw outputs from the latest run, on the final Phase 5 code: `docs/phase5/` (contract tests, coverage, Slither, service and site tests). Earlier runs: `docs/phase3/`, `docs/phase2/`.

## 1. Guarantee → enforcement → tests

| # | Guarantee | Enforced in | Tests |
|---|---|---|---|
| G1 | 21,000,000 supply, never more | `TacForgeToken.initialize` (r10): once per clone, factory only, in the creation transaction; the implementation is locked; no mint or burn | `test_G1_*` (4), `invariant_G1_supplyConstant` |
| G2 | No presale or team allocation; creator pays the same | Whole supply to `TacForgeMint`; `mint(to)` has no amount | `test_G2_*` (3) |
| G3 | No admin powers | No owner or roles in token, mint or factory; immutables. r10: each launch is two EIP-1167 clones whose code is exactly the 45-byte standard forwarder with the implementation's address inside it (no admin, no implementation slot, nothing to upgrade); initialisers run once, factory only; implementations locked. No `delegatecall` or `selfdestruct` in the implementations, factory or Treasury (bytecode scan + source scan) | `test_G3_*` (4, incl. exact clone bytecode and `test_G3_initialisersOnceOnlyAndImplementationsLocked`); `Adversary2` `test_CHECK_cloneOutsideFactoryIsUselessAndIsNotALaunch`; `Security.t.sol` implementation-wiring constructor tests |
| G4 | Mints ≤ 525; escrow covers every refund | `minted` counter + graduation latch; exact pulls | `test_G4_*` (2), `invariant_G4_*` (2), `testFuzz_mintMath` |
| G5 | Graduation automatic, atomic, once, at the spec price | `_graduate()` inside the last mint; `minSharesOut` = exact founding shares | `test_G5_*` (4), `testFuzz_graduationOpensAtMintPrice`, `invariant_G5_*`, fork `test_fork_fullCycle_*` |
| G6 | Liquidity never withdrawable | LP credited to `TacForgeMint`, which has no remove, operator or shield path | `test_G6_*` (2), fork `test_fork_lpSharesBelongToMintContract` |
| G7 | Team touches only the Treasury (multisig) | `Treasury` is the only owned contract; it can't be renounced | `test_G7_*` (3) |
| G8 | Exactly 20,000 per mint; one mint per launch per transaction | Constant `MINT_SIZE`; EIP-1153 transient flag | `test_G8_*` (4) |
| G9 | Reentrancy guards; no `tx.origin` | Solady `ReentrancyGuardTransient`; activator transient lock; no `tx.origin` (bytecode scan of leaf contracts, source scan of all, and Slither's `tx-origin` detector: no result) | `test_G9_*` (6, including `ReentrancyTest`) |
| G10 | No deposit into Tacit's pool before graduation | Token `_beforeTokenTransfer` | `test_G10_*` (2), `testFuzz_lockedTransferToPoolUsesTheG10Error`, fork full cycle (real `wrap` and real public AMM both revert) |
| G11 | No TacForge contract can sign or authorise for anyone (none implements EIP-1271) | Not implemented. Note: the gasless paths *accept* ERC-1271 signatures from contract wallets, after trying plain ECDSA first (`SigCheck`) | `test_G11_*`, fork `test_fork_permit2CannotMoveEscrowedTac`, `test_ACCEPTED_I2_*`, `test_FIXED_I1_*` |
| G12 | Gasless paths are non-custodial | EIP-712 (domain binds chain + contract), fee caps, one-time nonces (cancellable with `cancelNonce`), deadlines, try-permit | `GaslessTest` (14), `AdversaryTest` (28) |
| G13 | Failed launches refund in full | `openRefunds` / `refund` / `refundBySig`; latch; retirement trigger | `test_G13_*` (11), `testFuzz_refundMath`, `testFuzz_refundQuoteIsSuperadditiveAndBounded`, `invariant_G13_*`, fork `test_fork_retirementOpensRefunds` |
| G14 | No transfers before graduation; permanent unlock | Token `_beforeTokenTransfer`; one-way `unlocked` set only by `MINT` | `test_G14_*` (5), `TransferLockFuzzTest` (4), `invariant_G14_*` |
| G16 | A graduation failure can never trap funds (r7). No owner, Treasury or admin can move escrowed TAC or reserved tokens: they leave only into the pool at graduation, as the bounty to whoever paid for a successful graduation, or to minters through refunds | `_tryGraduate` runs `graduateSelf()` in `try/catch`; `retryGraduation()` is permissionless; `_failure()` opens refunds 7 days after `soldOutAt`; `graduateSelf` reverts with `OnlySelf` for any other caller; `GRADUATION_MIN_GAS` floor | `Graduation.t.sol` (pending, retry, bounty to the retrier, 7-day refunds, gas floor, `testFuzz_G16_noPrivilegedAddressCanMoveEscrowOrReserve`, `testFuzz_G16_pendingAlwaysResolvesWithoutTrappingFunds`); `Invariant.t.sol` `invariant_G16_graduationFailureNeverTrapsOrLeaksFunds` (random AMM failures, retries and privileged calls); `MainnetFork.t.sol` `test_fork_G16_failedGraduationThenRetryOnTheRealAmm` |
| G15 | No individual receives fees, except the graduation bounty that pays for graduation gas: all mint fees (2.625 TAC) to the sender of the graduating mint. The mint price goes into the token's pool; only the 20 TAC launch fee goes to the Treasury (r6) | The factory pays the launch fee to its immutable `TREASURY`. The mint contract has no Treasury address; at graduation it pays `GRADUATION_BOUNTY = FEE × MINTS` to the transaction sender and puts `PRICE × MINTS` (262.5 TAC) into the pool | `Guarantees.t.sol` `test_G15_mintFeesAreTheBounty_treasuryGetsOnlyTheLaunchFee`, `test_G15_bountyIsExactlyAllTheFees`, `test_fixedPriceForEveryLaunch`; `Fuzz.t.sol` `testFuzz_graduationPutsThePriceInThePoolAndFeesToTheBounty`; `Invariant.t.sol` `invariant_G15_treasuryOnlyEverHasTheLaunchFee`; `Adversary2.t.sol` `test_CHECK_treasuryGetsOnlyLaunchFee` |

## 2. Slither (0.11.x, 102 detectors): 48 results, each justified

**r10 rerun (2026-12-05): 48 results, up from 42** (`docs/r10/slither.txt`). Compared finding by finding, all six new
results come from the clone refactor and none is a vulnerability:
- **+3 missing-zero-check:**
  - `TacForgeFactory` constructor, `mintImplementation` and `tokenImplementation`. The constructor reads both
    implementations' getters (`FACTORY()`, `TAC()`, `initialized()`, ...), and those calls revert on an address with no
    code, so a zero (or codeless) implementation can't produce a factory. Tested:
    `test_constructorRejectsZeroOrCodelessImplementations`.
  - `TacForgeMint.initialize`, `creator`. Only the factory can call it, and it passes `msg.sender` of `createLaunch` or
    the signer that `SigCheck` verified for `createLaunchBySig`, which rejects `address(0)`. `CREATOR` is informational:
    it has no powers and no allocation (G6).
- **+3 naming-convention:** the new immutables `TacForgeFactory.MINT_IMPLEMENTATION`, `TOKEN_IMPLEMENTATION` and
  `TacForgeToken.FACTORY` (UPPER_CASE on purpose, like every other immutable). `POOL_ID` moved from a variable to a view
  function (−1 variable, +1 function): it is now computed from the per-launch token asset id.
- **unused-return and reentrancy-no-eth (`_create`) unchanged in count**; only the constructor's signature changed (7
  arguments). `_create` now writes `launches`/`isLaunch` after the clones' `initialize` calls. Those reach only our own
  clones and Tacit's immutable pool (`registerWrappedAuto`), and both entry points are `nonReentrant`.
- Nothing else changed.

**r7 rerun (2026-12-04): 42 results, up from 40** (`docs/r7/slither.txt`). Compared finding by finding:
- **+3 timestamp:** `_failure()`, `graduationPending()` and `retryGraduation()` compare `block.timestamp` with
  `soldOutAt + GRADUATION_RETRY_WINDOW` (7 days). Intended, like the existing `DEADLINE` checks: a validator can shift
  the timestamp by seconds, which doesn't matter against a 7-day window.
- **reentrancy-benign moved:** "Reentrancy in `_graduate`" is now "Reentrancy in `graduateSelf()`" (`lpShares` is written
  after the AMM call). `graduateSelf` reverts unless `msg.sender` is the launch itself; it only runs inside `mint`,
  `mintBySig` or `retryGraduation`, which hold the transient reentrancy lock; and the AMM and token are fixed contracts.
- **−1 reentrancy-benign:** "Reentrancy in `mintBySig`" is gone. Graduation is now an external self-call inside a
  try/catch, so Slither no longer follows the AMM call into `mintBySig`'s body. The protection is unchanged.
- Nothing else changed. The compiler's "can be restricted to pure" note on `refundQuote` predates r7.

**r6 rerun (2026-12-04): 40 results, down from 43** (`docs/r6/slither.txt`). Compared finding by finding:
- **−3 naming-convention:** `TacForgeMint.PRICE` and `FEE` were immutables and are now constants (UPPER_CASE is the
  convention for constants, so Slither no longer flags them), and `TacForgeMint.TREASURY` no longer exists (r5).
- **divide-before-multiply moved, not removed:** the constructor check `FEE * MINTS < GRADUATION_BOUNTY` was removed in
  r5; the same pattern is now reported on the constant `GRADUATION_BOUNTY = FEE * MINTS` with `FEE = PRICE / 100`. It is
  exact: 0.25e18 / 100 = 0.0025e18 with no remainder (`test_G15_bountyIsExactlyAllTheFees`).
- No new detector fired. Every other result is identical to the Phase 5 run and keeps its justification below.

Command: `slither . --filter-paths "lib/|test/|script/"` from `contracts/`. One finding was fixed rather than justified (below).

| Detector (impact) | Count | Where | Why it is acceptable |
|---|---|---|---|
| arbitrary-send-erc20 (High) | 1 | `TacForgeMint.mintBySig`: `TAC.safeTransferFrom(a.payer, msg.sender, relayerFee)` | `a.payer` must have signed this exact `MintAuth` (EIP-712; the domain binds the chain and this launch). `relayerFee ≤ a.maxRelayerFee`, the nonce is single-use, and there is a deadline. Tested: `test_G12_relayerCannotChargeMoreThanSigned`, `…CannotRedirectTheTokens`, `…signatureCannotBeReplayed`, `…wrongSignerRejected`, `…signatureForOneLaunchDoesNotWorkOnAnother` |
| arbitrary-send-erc20-permit (High) | 2 | `TacForgeFactory.createLaunchBySig`: pulls the launch fee and relayer fee from `a.creator` | Same reasoning: `LaunchAuth` signs the full launch parameters (nested EIP-712 struct), the fee cap, the nonce and the deadline. The permit is only tried; a failed or front-run permit doesn't grant anything new. Tested: `test_G12_createLaunchBySig_*` |
| reentrancy-no-eth (Medium) | 1 | `TacForgeFactory._create`: state written after the clones are initialised (r10; was `new TacForgeMint(...)`) | The only external call outside our own clones is Tacit's immutable `ConfidentialPool.registerWrappedAuto`, which calls back only our token's `decimals()`/`MINTER()`. Both entry points are `nonReentrant` (tested: `test_G9_factoryCannotBeReentered`) |
| divide-before-multiply (Medium) | 1 | `TacForgeMint` constructor: `FEE * MINTS < GRADUATION_BOUNTY` with `FEE = price / 100` | Intentional and exact. The check must compare the fees actually collected (`FEE` per mint, as charged) with the bounty paid out of them. Prices move in 0.01 TAC steps, so `FEE` never rounds (tested: `test_G15_bountyIsAlwaysCoveredByTheFees`) |
| unused-return (Medium) | 1 | `TacForgeFactory` constructor ignores 4 of 6 fields of `pool.assets()` | Only `registered` and `underlying` are needed, to check that the TAC asset id really is TAC |
| reentrancy-benign (Low) | 5 | `lpShares` written after the public-AMM call; `isLaunch` after creation; `refunding` after a permit attempt | The external parties are Tacit's immutable pool and public AMM, our own token, or a permit on our token or TAC. All paths are `nonReentrant`. `lpShares` is informational, since the real record is in the pool |
| reentrancy-events (Low) | 1 | `TacForgeActivator.activate` emits after `activateExit` | The event needs the result. The activator has its own transient reentry lock (tested: `test_activateCannotBeReentered`) |
| timestamp (Low) | 6 | The 7-day mint deadline and signature deadlines | Validators can shift a timestamp by seconds, which doesn't matter for a 7-day window or user-chosen deadlines. The deadline boundary is tested (`test_G13_mintOnTheDeadlineSecondStillWorks`) |
| assembly (Info) | 3 | `tload`/`tstore` for one mint per transaction and the activator lock | EIP-1153 transient storage, available on mainnet since Cancun. Slots are `keccak256(label) - 1` |
| naming-convention (Info) | 22 | `UPPER_CASE` immutables | Deliberate: immutables read as constants (Solady's and Tacit's style) |
| ~~missing-zero-check~~ | ~~1~~ | `TacForgeToken` constructor | **Fixed:** reverts with `ZeroAddress()` (r10; was `ZeroPool()`) (tested) |
| missing-zero-check (Low, r10) | 3 | Factory constructor (implementations); `TacForgeMint.initialize` (`creator`) | See the r10 rerun notes above |
| naming-convention (Info, r10) | +3 | New UPPER_CASE immutables | Same convention as the other 22 |

## 3. Self-review notes (things an auditor should look at first)

1. **Graduation depends on Tacit's public AMM** (`TacitPublicAmm.createPairAndAddLiquidityPublic`). **r7 (G16):** if it reverts for any reason, the last mint still succeeds. The attempt runs in a self-call (`graduateSelf`) inside `try/catch`, so every effect of the attempt (the `graduated` flag, the token unlock, both approvals) rolls back, no bounty is paid, and the launch emits `GraduationPending`. Anyone can call `retryGraduation()`; the caller of the retry that succeeds gets the bounty. If it isn't graduated `GRADUATION_RETRY_WINDOW` (7 days) after `soldOutAt`, or Tacit retires its pool, refunds open through the normal refund path. A graduation attempt needs `GRADUATION_MIN_GAS` (r10: 2,500,000, sized for Glamsterdam; was 700,000) gas left, so a caller can't force a failure by sending too little gas (EIP-150 would otherwise let the outer call survive an out-of-gas inner call). Mints after the sell-out revert with `SoldOut`, so G4 holds while pending. Tests: `test/Graduation.t.sol` (11, incl. 2 fuzz), `invariant_G16_graduationFailureNeverTrapsOrLeaksFunds`, `test_fork_G16_failedGraduationThenRetryOnTheRealAmm`. G10 and G14 mean no one can seed the pool early. An empty pool slot created early (`createPair`) is harmless (tested on the fork against the real pool).
2. **Someone could front-run registration of the token asset.** That isn't possible: (r10) the token clone is created, initialised and registered in the same factory transaction, and `registerWrappedAuto` requires code at the address (`ReflectionLib.sol:517`).
3. **The last minter pays the graduation gas:** 485,337 gas versus 85,044 for a normal mint (r7 mainnet fork; r6 was 462,413, and the self-call and try/catch add about 21k). The `GRADUATION_BOUNTY`, all the mint fees (2.625 TAC, r6), covers the extra 400,293 gas at up to ~6.0 gwei (SPEC §2.4). Above that, the last minter is out of pocket; the UI warns them.
4. **Tokens sent to the mint contract with `transfer` instead of `refund` are not paid out** and stay there forever. Graduation moves exactly `RESERVE`, so stray tokens can't change the pool's opening price.
5. **TAC sent to the mint contract outside `mint`** stays there forever, and is ignored by every payout calculation.
6. **The real pool reports our G10 revert as `TransferFromFailed()`**, because Solady `SafeTransferLib` replaces the error (seen on the fork). The UI has to explain this as "Tokens unlock at graduation."
7. **Pool retirement after graduation** freezes the locked liquidity in v0. This is a disclosed risk; see `docs/V1-IDEAS.md`.
8. **Reserved names (r4):** "Tacit Token", anything containing "TacForge" or "Official", and the ticker "TAC" are rejected in any letter case (A–Z only: `_lower` doesn't fold other letters). Lookalikes using other characters (Cyrillic letters, zero-width spaces, "Tac1t") are not caught on-chain. The site hard-blocks the reserved set with an exact mirror of the contract rule (parity-tested against the deployed factory, `web/tests/fork.test.ts`) and asks the creator to acknowledge lookalike warnings.
9. **Clones (r10).** Each launch is a canonical EIP-1167 clone of `TacForgeMint` and of `TacForgeToken`
   (`src/lib/EIP1167.sol`, the same 45 bytes OpenZeppelin's `Clones` deploys; `test_G3_noDelegatecallOrSelfdestruct`
   compares each launch's code byte for byte). Points to check: (a) `initialize` on both is `OnlyFactory` and one-shot,
   and the factory calls both in the creating transaction, so nothing can run in between; (b) the implementations lock
   themselves in their constructors and the factory refuses unlocked or mis-wired ones; (c) values shared by all
   launches are immutables in the implementations' code, per-launch values are storage set once; (d) nothing in our code
   can destroy or change an implementation, so the clones' fixed target can't disappear; (e) under Glamsterdam pricing
   the largest deploy transaction (the mint implementation) is 15.94M gas, about 5% under the 16,777,216 cap. Adding
   code to `TacForgeMint` could push it over: `docs/GAS.md` has the measurement to rerun.

## 4. Not yet verified

Everything that can only be verified on mainnet, and how each will be verified safely, is listed in
`docs/LAUNCH-CHECKLIST.md` §3. In short: real SP1 proofs through Tacit's relay (private mint and swap), relay policy and fees
for our recipes (Q4, Q8), gasless flows against real mempool conditions, the real `createNextGen`, the Treasury Safe, and a
human audit.

## 5. Adversarial review of the gasless paths (Phase 2 follow-up, 2026-12-04)

**Method.** A separate reviewer with a fresh context, which had not seen the authors' reasoning, was given the code and
one job: break `createLaunchBySig`, `mintBySig`, `refundBySig` and the activator. It covered cross-chain and cross-launch
replay, signature malleability, front-running, relayer griefing, fee theft, and reentrancy through a hostile router. It
proved each claim with a Foundry test. Its 26 tests are kept in `contracts/test/Adversary.t.sol` as regression tests.
Tests for fixed findings were rewritten to assert the fix (`test_FIXED_*`), accepted findings are `test_ACCEPTED_*`, and
blocked attacks are `test_BLOCKED_*`.

**Result.** No Critical, High or Medium findings. 4 Low and 5 Info: 3 fixed, 6 accepted with mitigations.

| ID | Finding | Severity | Outcome |
|---|---|---|---|
| L-1 | The graduation bounty went to the *signer*, while the *relayer* paid the ~388k graduation gas. Relayers would avoid the 525th signed mint | Low | **Fixed.** The bounty goes to the account that sends the graduating transaction (`_mintOne(payer, to, gasPayer)`). The relayer subtracts the bounty from its fee (`Relayer.graduationCredit`). On the router path the sender is the escrow, so the bounty is swept to the user; the activator bot only runs recipes whose tip covers its gas. Tests: `test_FIXED_L1_*`, `test_bountyGoesToTheRelayerThatPaysGraduationGas`, `test_ACCEPTED_activatorPathBountyGoesToUser`, relayer unit test "charges less on the graduating mint" |
| L-2 | A signed authorisation, especially one bundled with a permit, couldn't be cancelled | Low | **Fixed.** `cancelNonce(nonce)` on `TacForgeMint` and `TacForgeFactory`, idempotent, with an event. A signer with no ETH uses short deadlines instead (the UI must default to 15 minutes; SPEC §6). Tests: `test_FIXED_L2_*` |
| L-3 | A third party can copy a signed payload from the mempool and submit it first with a zero fee. The relayer's transaction then reverts, and the copier pays about the same gas for nothing | Low | **Accepted.** The signer still gets exactly what they signed. Mitigation: the relayer can submit privately (`SUBMIT_RPC_URL`, e.g. Flashbots Protect). Test: `test_ACCEPTED_L3_*` |
| L-4 | A signer can revoke approval after signing, so the relayer's transaction reverts | Low | **Accepted.** The relayer simulates immediately before sending (two estimates and a simulation) and never relays the same authorisation twice. Test: `test_ACCEPTED_L4_*` |
| I-1 | Solady's `isValidSignatureNow` skips ECDSA whenever the signer has code, so an EIP-7702-delegated EOA couldn't sign gaslessly | Info | **Fixed.** `src/lib/SigCheck.sol` tries ECDSA first, then ERC-1271 if the signer has code. Tests: `test_FIXED_I1_*` (including "a delegated EOA still rejects other keys") |
| I-2 | A contract wallet with a permissive `isValidSignature` can be spent by anyone | Info | **Accepted.** That's the wallet's bug. G11's wording was clarified: TacForge never signs, but it accepts ERC-1271 signatures. Test: `test_ACCEPTED_I2_*` |
| I-3 | TAC sent to the activator outside a recipe can be claimed by anyone | Info | **Accepted.** The activator never holds TAC between transactions by design; the UI never sends TAC there. Test: `test_ACCEPTED_I3_*` |
| I-4 | MintAuth and RefundAuth share one nonce space per launch | Info | **Accepted and documented.** Signers use random 256-bit nonces (SPEC §6). Test: `test_ACCEPTED_I4_*` |
| I-5 | Anyone can fill the 25 v0 launch slots, for 500 TAC plus gas | Info | **Accepted with monitoring** (the owner, 2026-12-04). No admin power was added. The monitor announces every launch and warns at 5 slots left, when the cap is full, when one creator holds 3+ slots, and on 3+ launches within an hour (`services/src/monitor/checks.ts`, unit-tested) |

**Attacks that failed** (each has a `test_BLOCKED_*` test):
- replay across launches, chains, the factory and mint domains, and the mint and refund typehashes;
- reuse through high-s or 64-byte compact re-encodings after the nonce is spent;
- `address(0)` and contract payers without `isValidSignature`;
- raising the fee above the cap, redirecting the recipient, or swapping the launch parameters or creator;
- taking more than the signed refund fee, or profiting from refund rounding;
- a hostile router crediting the tip twice, re-entering `activate`, or minting twice in one activation;
- a tip leaking to the next activator;
- an EIP-712 encoding mismatch (checked against an independent encoding);
- overlap between minting and refunds at the deadline second.

**Reviewer's caveat.** The activator results assume that one `ExitCall` both pushes the tokens and runs the call, as the
mock does. That is confirmed on the real router by the fork test `test_fork_routerRecipeMintsViaActivator` and by the
services' end-to-end test on a local mainnet fork.


## 6. Phase 5 self-review against G1–G15 (final code, 2026-12-04)

**Method.** The final source of every in-scope contract was re-read line by line against each guarantee, and the full suite
was re-run on it: 143 tests including 19 fuzz tests at 1,000 runs, the 525-mint fuzz at 256 runs, 12 invariants at
1,000 runs × 256 calls, and 8 mainnet-fork tests (`docs/phase5/forge-test.txt`); 100% line, statement, branch and function
coverage (`coverage.txt`); Slither 43 results, identical finding-for-finding to Phase 3 (`slither.txt`). This is the
authors' own review. It is not a substitute for the human audit.

| # | Holds on final code? | What the review checked | Residual note |
|---|---|---|---|
| G1 | Yes | `_mint` is called once, in the token's `initialize` (r10), which runs once per clone and never on the locked implementation. Solady `ERC20` exposes no public mint or burn | — |
| G2 | Yes | Whole supply to `TacForgeMint`; `mint(to)` has no amount; `CREATOR` is read nowhere in a payout | — |
| G3 | Yes | No `Ownable`/roles in token, mint, factory or activator; all config immutable; launches are non-upgradeable EIP-1167 clones (r10); no `delegatecall`/`selfdestruct` in our own code beyond the clone's fixed forwarder | Tacit's own admin powers over its pool are out of our control (AUDIT-BRIEF §4) |
| G4 | Yes | `_checkMintOpen` rejects after `graduated`, which is set in the 525th mint; every mint pulls exactly `PRICE + FEE` before transferring tokens | — |
| G5 | Yes | `_graduate` runs only at `n == MINTS`; `minSharesOut` equals the founding-share count, so it reverts unless the pool was empty | If Tacit's AMM reverts, the last mint reverts and the launch refunds after the deadline (tested) |
| G6 | Yes | No remove, operator, shield or transfer path for LP shares exists in `TacForgeMint` | Pool retirement after graduation freezes LP (disclosed, V1-IDEAS) |
| G7 | Yes | `Treasury` is the only owned contract; `renounceOwnership` reverts | Ownership can still be *transferred*, including to a single key. The site now reads the owner live and shows a warning unless it is a contract with threshold ≥ 2; add a monitor alert on `OwnershipTransferred` (LAUNCH-CHECKLIST §1, step 11) |
| G8 | Yes | `MINT_SIZE` constant; EIP-1153 flag per launch per transaction | Minting *different* launches in one transaction is allowed by design |
| G9 | Yes | `nonReentrant` on every external state-changing function that makes an external call; activator transient lock; no `tx.origin` | `cancelNonce` is unguarded; it makes no external calls |
| G10 | Yes | Token rejects `to == CONFIDENTIAL_POOL` until `unlocked`; real `wrap` and public AMM deposit both revert on the fork | Reported by Tacit as `TransferFromFailed()`; the site translates it (tested against the real pool) |
| G11 | Yes | No `isValidSignature` in any TacForge contract | Gasless paths *accept* ERC-1271 signatures (I-2) |
| G12 | Yes | Unchanged since the adversarial review: domain-bound EIP-712, fee caps, nonces, deadlines, try-permit | — |
| G13 | Yes | `refundQuote` rounds down, so total refunds never exceed what was paid; refunds open on deadline or retirement | Rounding dust (< 1 wei per refund) stays in the contract |
| G14 | Yes | `_beforeTokenTransfer`: before unlock, only from or to `MINT`; `unlocked` is one-way | A holder can `transfer` tokens to `MINT` instead of refunding; they are lost (§3.4) |
| G15 | Yes, on-chain (r6) | Only the 20 TAC launch fee reaches the immutable `TREASURY`. All mint fees (2.625 TAC) go once, as the bounty, to the graduating transaction's sender; the mint price goes into the token's locked pool. The mint contract holds no Treasury address | Rechecked in §8 |

**Findings from this review, all fixed in Phase 5:**

| ID | Finding | Severity | Fix |
|---|---|---|---|
| P5-1 | NatSpec for `openRefunds` (mint) and `createLaunch` (factory) was attached to `cancelNonce`, so generated docs described the wrong function | Info (docs only) | Moved to the right functions; no logic change |
| P5-2 | The site sent no anti-framing headers, so the signing pages could be embedded in another site (clickjacking) | Low (site) | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `no-referrer`, `nosniff`, a restrictive `Permissions-Policy`, and no `X-Powered-By`; tested on three pages |
| P5-3 | "Accepted with monitoring" for I-5 had no monitoring behind it | Low (ops) | Slot alerts added to the monitor, with tests |
| P5-4 | A swap quote could in principle be paired with a different amount if inputs changed while a quote was in flight | Info (site) | Quotes are now keyed by their exact inputs; a mismatched quote is never shown or used for the slippage floor |
| P5-5 | The Treasury ledger labelled launch fees "Transfer in" (fees are pulled from the creator, not sent by the factory) | Info (site) | Fees are matched to `LaunchCreated` in the same transaction; found by the Phase 4 page tests |

## 7. Site and services: out of audit scope, reviewed internally

**r7 trade panel.** The token page's buy/sell panel is a front end to Tacit's AMM only: the wallet calls
`TacitPublicAmm.swapPublic` directly, exact in, with `minAmountOut` and a 10-minute deadline. TacForge deploys no router
and holds nothing during a swap. Approvals are for the exact amount, never unlimited. The quote maths
(`web/src/lib/quote.ts`) reproduces Tacit's `_ammOut` and unit alignment and is checked to the wei against the on-chain
`quoteSwap` on the fork (`web/tests/fork.test.ts`). Price impact above 15% needs an explicit confirmation. Tacit's pool
and AMM emit no swap event, so the price chart reads the pool's reserves at each block where the token moved in or out
of the pool.

**r7 preview mode (`PREVIEW=1`).** No wallet is ever asked anything: `connect` and `wallet` throw, and the page tests
install a fake wallet and check that it receives zero requests on every page. The example launches are fixtures,
labelled on every page where they appear.

Neither the site (`web/`) nor the services (`services/`) can move a user's funds beyond what the user signs in their own
wallet, so they are outside the human audit's scope. They were reviewed internally:

**Site**
- Every number and check is read from the chain at request time. The rug check is only as honest as the RPC it reads;
  the site shows the block number so anyone can re-check on a block explorer. Run our own RPC node or a paid provider in
  production, and consider cross-checking a second provider (LAUNCH-CHECKLIST).
- Approvals are exact (price + fee, the refund amount, the swap amount), never unlimited. Every transaction is simulated
  before the wallet sees it, and the wallet is switched to the site's chain first.
- Creator-supplied text (name, ticker) is rendered as escaped text only; the metadata link is never fetched, linked or
  rendered. No raw HTML injection anywhere.
- The "LOCAL TEST DATA" banner hides only when config says mainnet, the RPC itself reports chain 1, and a factory is set.
- Reserved names mirror the contract exactly (parity test against the deployed factory over 16 names and 8 tickers).
- The Treasury owner is read live, with a warning unless it is a contract reporting a threshold ≥ 2.
- Security headers as in P5-2. A full script Content-Security-Policy needs per-request nonces and is a hosting task.
- Private flows are hidden unless `TACFORGE_EXPERIMENTAL_PRIVATE=1`; the vendored Tacit library (MIT) is unmodified and
  its recipe encoding is tested against the deployed router.
- Tests: 74 unit/component (including 8 against the local mainnet fork) and 24 page tests with axe WCAG 2.1 AA.

**Services** (relayer, activator bot, monitor; Phase 3)
- The bot key is read once into a closure and never logged; logs redact 32-byte hex.
- The relayer validates eight conditions before spending gas, and simulates before sending (OPERATIONS.md §2).
- Both gas-paying services are experimental and off by default. Their 10% margin above gas is swept weekly to the
  Treasury (`services/src/sweep`), which refuses any destination but the factory's own Treasury.
- Tests: 56 unit and 7 end-to-end steps on local mainnet forks, including a real sweep through Tacit's AMM
  (`docs/phase5/services-*.txt`).

## 8. Adversarial review of the r5 and r6 changes (2026-12-04)

Scope: `git diff ec3632e -- contracts/src`, the fixed price (r5), the Treasury receiving only the launch fee (r5), and
the 10,000-token mint with all fees as the bounty (r6). A fresh adversarial subagent reviewed it in two rounds. It changed
nothing under `contracts/src` and wrote its proofs as tests in `contracts/test/Adversary2.t.sol` (23 tests, all passing).
This is an AI review, not a human audit.

**Result: no Critical, High or Medium findings.** No one can take funds, block graduation, or open a pool at a wrong price.

| ID | Severity | Finding | Status |
|---|---|---|---|
| L-1 | Low | **The last mint is a profitable race.** It costs 0.2525 TAC and receives the 2.625 TAC bounty (all mint fees), plus 10,000 tokens worth ~0.249 TAC: about +2.62 TAC before gas, against ~0.04 TAC of graduation gas at the median gas price. Bots, builders and relayers will compete for it; a relayer holding a user's signed last mint can send its own first. The beaten minter's transaction reverts: they lose gas only, never TAC, and their signature stays unused. Funds are never at risk. Tests: `test_FINDING_L1_lastMintIsNetProfitableRace`, `test_FINDING_L1_snipedLastMinterLosesOnlyGas`, `test_FINDING_L1_relayerCanTakeLastMintAheadOfSignedUser` | **Accepted by the owner (2026-12-04).** Disclosed on the site's risk page and in SPEC §2.4. Relayers, if ever switched on, should submit privately (`SUBMIT_RPC_URL`) so a signed last mint can't be copied from the public mempool |
| I-1 | Info | TAC or tokens sent straight to a launch contract are stuck forever. They can't move the opening price, because graduation uses constants, not balances. `test_FINDING_I1_tacDonationIsStrandedButCannotMovePrice` | Accepted; documented in SPEC G15 |
| I-2 | Info | The share check passed to Tacit is a minimum, not an equality; the code comment said "exactly". Only reachable if G10 (no pool deposits before graduation) were broken. `test_FINDING_I2_minSharesOutIsAMinimumNotEquality` | Comment corrected. Optional hardening (`if (shares != expected) revert`) not applied, pending the owner |
| I-3 | Info | Docs and NatSpec still described r5 (fees into the pool); `refundQuote` could be `pure` | Docs and NatSpec rewritten for r6. `refundQuote` left as `view` (cosmetic; changing it alters the ABI) |

**Attacks that failed:** unaligned pool amounts (all r6 amounts are multiples of 10¹⁰ and fit Tacit's 64-bit reserves);
a different opening price (262.5 TAC / 10.5M tokens, 5,250,000,000,000 shares exactly, matching Tacit's own square root);
running short at graduation (265.125 TAC in = 262.5 to the pool + 2.625 bounty, 0 left); refund shortfalls at 10,000
tokens per mint (exact per mint, fuzzed split refunds never over-pay, full refunds if Tacit retires at 1,049 mints);
blocking graduation with a pre-created pair; profitable mint-and-dump for anyone but the last minter (a whale buying all
1,050 mints gets back ~131.05 of 262.5 TAC); replaying, swapping or cross-factory reuse of launch signatures, including
signatures made with the old price-carrying type.

**Not verified by this review:** the reviewer used mocks only; the mainnet-fork suite (real Tacit pool) is run separately
(`docs/r6/forge-test.txt`), and the real graduation gas (400,293 extra) is measured there by
`test_fork_graduationGasIsCoveredByTheBounty`. TAC is assumed to have no transfer hooks. How hard bots race for the last
mint can only be seen on mainnet.
