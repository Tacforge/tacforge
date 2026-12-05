# TacForge audit brief

For an auditor (r5: v0 is going to mainnet AI-reviewed; this brief serves an AI audit now and a human audit later). TacForge is a fair-mint token launchpad **built on Tacit** (github.com/z0r0z/tacit). It is a community
project, not an official Tacit product. Nothing has been deployed to mainnet. The protocol design is in `docs/SPEC.md`
(r6), and the security notes are in `docs/SECURITY.md`.

## 1. Scope

Repository: `tacforge/` (git). Audit the commit you are given; every result below was produced at it.

| File | nSLOC | In scope |
|---|---|---|
| `contracts/src/TacForgeMint.sol` | 248 | Yes: the core. Fair mint, escrow, graduation into Tacit's AMM, refunds, gasless mint and refund |
| `contracts/src/TacForgeFactory.sol` | 183 | Yes: launch creation, v0 caps, gasless launch, reserved names |
| `contracts/src/TacForgeToken.sol` | 43 | Yes: fixed supply; transfer and pool-deposit lock until graduation |
| `contracts/src/TacForgeActivator.sol` | 52 | Yes: runs Tacit router exit recipes and pays the recipe's TAC tip |
| `contracts/src/Treasury.sol` | 18 | Yes: multisig-owned sink for the 20 TAC launch fees (r5: the only fee it receives) |
| `contracts/src/lib/SigCheck.sol` | 10 | Yes: ECDSA-first, then ERC-1271 signature check for the gasless paths |
| `contracts/src/interfaces/ITacit.sol` | 85 | Check that the interfaces match Tacit's deployed ABI |
| `contracts/script/Deploy.s.sol` | 63 | Yes: constructor wiring, the mainnet broadcast guard, and the Treasury-owner-is-a-contract check |
| `services/src/**` | ~1.2k lines TS | **Out of audit scope, reviewed internally** (`docs/SECURITY.md` §7). Relayer, activator bot and monitor (`docs/OPERATIONS.md`). They hold a gas-only hot key and can't move user funds beyond what users sign |
| `web/src/**` | ~2.0k lines TS/TSX (excluding generated ABIs and the vendored library) | **Out of audit scope, reviewed internally** (`docs/SECURITY.md` §7). The site: reads chain state, builds exact-amount transactions the user signs in their own wallet. Includes Tacit's MIT dapp library, vendored unmodified (`web/src/vendor/tacit`) |

Out of scope: Tacit itself (`ref/tacit`, mainnet addresses below); Solady v0.1.26; forge-std.

Toolchain: Solidity 0.8.30 (EVM `prague`), optimizer 200 runs, Foundry. `isolate = true` in `foundry.toml` is required,
because each test call is then its own transaction and EIP-1153 transient storage behaves as it does on mainnet.

```sh
cd contracts && forge test                      # 184 tests: unit, fuzz, invariants, adversarial, 11 mainnet-fork tests (public RPC, no keys)
forge coverage --no-match-coverage "test|script"
slither . --filter-paths "lib/|test/|script/"
```

Outputs of these commands on the final code (r7) are in `docs/r7/`: 184/184 passing (including the full 1,050-mint
fuzz and invariants at 1,000 × 256), 100% line/statement/branch/function coverage of `src/`, and Slither's 42 results
(43 before r5; the difference is explained in `docs/SECURITY.md` §2). The authors' own guarantee-by-guarantee review of the final code is
`docs/SECURITY.md` §6, and the r5/r6 adversarial review is §8.

## 2. Architecture

```
creator ──createLaunch(+20 TAC)──▶ TacForgeFactory ──new──▶ TacForgeMint ──new──▶ TacForgeToken (21M, all to the mint)
                                     │ 20 TAC                  │  └─ registerWrappedAuto(token) on ConfidentialPool
                                     ▼                         │
                                  Treasury (launch fees only)  │  mint(): 0.2525 TAC in → 10,000 tokens out (×1,050)
                                                               │  1,050th mint → _graduate():
                                                               │     token.unlock(); 2.625 TAC bounty (all fees) → tx sender
                                                               │     createPairAndAddLiquidityPublic(10.5M tokens, 262.5 TAC)
                                                               │     LP shares credited to TacForgeMint forever (no remove path)
                                                               │  deadline (7 days) or pool retired → refunds (TAC back, pro rata)
user (private TAC note) ──Tacit relay unwrap──▶ ConfidentialRouter escrow ──calls──▶ TacForgeMint.mint / Activator.creditTip
                                                ▲ activateExit (permissionless) ◀── TacForgeActivator.activate ◀── bot (paid the TAC tip)
```

- **Fair mint (r6):** 1,050 mints of exactly 10,000 tokens at a **fixed 0.25 TAC for every launch**, plus a 1% fee
  (0.0025 TAC): 0.2525 TAC per mint. The creator has no price choice. One mint per launch per transaction (EIP-1153 flag),
  and no amount parameter.
- **Graduation (r6):** happens inside the 1,050th mint. All mint fees (2.625 TAC) are the bounty, to the transaction's
  sender; the mint price goes into the pool: 10.5M tokens against 262.5 TAC, exactly the mint price. Nothing goes to the
  Treasury; the launch contract has no Treasury address.
- **Refunds:** if the launch has not graduated by the deadline, or Tacit's pool has a `successor` (it was retired), anyone
  can open refunds. Each token returns `amount × (PRICE + FEE) / 10,000e18` TAC, rounded down.
- **Gasless paths:** `createLaunchBySig`, `mintBySig` and `refundBySig` use EIP-712 signatures. Domains: "TacForgeFactory"
  and "TacForgeMint", version 1, each bound to its chain id and contract address. Each signature carries a nonce, a deadline
  and a maximum relayer fee, and its permits are only tried, never required. There is no EIP-1271 support.
- **Private path:** a TAC note leaves Tacit's pool into a router escrow, and the escrow calls `mint`. The activator runs
  `activateExit` and pays the tip. This path is experimental until an end-to-end mainnet proof has gone through.

## 3. Guarantees (each has tests; mapping in `docs/SECURITY.md` §1)

| # | Guarantee |
|---|---|
| G1 | Total supply is exactly 21,000,000, never more. No mint or burn after construction |
| G2 | No presale, team or creator allocation. The creator mints on the same terms as everyone |
| G3 | No admin powers over a launch, token or pool: no owner, roles, proxies, `delegatecall` or `selfdestruct` |
| G4 | At most 1,050 mints, and the escrow always covers every refund |
| G5 | Graduation is automatic, atomic, happens exactly once, and founds the pool with 10.5M tokens and 262.5 TAC: exactly the mint price |
| G6 | Graduated liquidity can never be withdrawn by anyone |
| G7 | The team controls only the Treasury, a multisig whose ownership can't be renounced |
| G8 | Exactly 10,000 tokens per mint; one mint per launch per transaction |
| G9 | Reentrancy guards everywhere state moves; no `tx.origin` |
| G10 | No deposit of a launch token into Tacit's ConfidentialPool before graduation |
| G11 | No TacForge contract implements EIP-1271, so none can authorise for anyone. (The gasless paths do accept ERC-1271 signatures from contract wallets) |
| G12 | Gasless paths are non-custodial: a relayer can't change what was signed or take more than the signed fee. Signers can cancel with `cancelNonce` |
| G13 | Failed launches refund in full, including the fee |
| G14 | No transfers before graduation except mints and refund returns; unlocks automatically and permanently at graduation |
| G15 | No individual receives fees, except the graduation bounty: all mint fees (2.625 TAC) to the sender of the graduating transaction, which covers graduation gas. The mint price goes into the token's locked pool; only the 20 TAC launch fee goes to the community treasury |

## 4. Trust assumptions about Tacit

TacForge relies on these Tacit mainnet contracts (addresses checked on a fork at block 26,560,000):

| Contract | Address | What we rely on |
|---|---|---|
| ConfidentialPool | `0x000000000Ed1eabD231Be41d93b719056F7febFC` | `registerWrappedAuto` is permissionless; `wrap` pulls with `transferFrom` (so our token's lock blocks it); `successor()` is set once and only by retirement; `pools(id).totalShares` is accurate |
| TacitPublicAmm | `0x00000000E36C7EC997CC59DCda9E03673B448119` | `createPairAndAddLiquidityPublic` founds a pool at the given reserves and credits LP shares to `to`, and nobody but that holder (or its approved `lpOperator`, which we never set) can remove them |
| ConfidentialRouter | `0x000000005dA3E3B73726af3c774Deeb9472D4992` | `activateExit` is permissionless, the escrow executes exactly the recipe's calls, and it sweeps leftovers to `finalRecipient` |
| TAC | `0xA1313eb9f3A445606D9583bcAc3ebeB56a858279` | A plain ERC-20 with no hooks or fee-on-transfer. Its only minter is the pool |

Assumed and **not** independently verified: the SP1 proofs and the relay; Tacit's admin powers over its own pool
(for example `shieldShares`, which only the owner can call, and `createNextGen`); and that Tacit won't upgrade any of the
above (they are not proxies at the cited block). If Tacit retires the pool **before** graduation, refunds open
(tested). If it retires the pool **after** graduation, the locked liquidity is frozen in v0 (disclosed;
`docs/V1-IDEAS.md`). Open questions sent to Tacit: `docs/QUESTIONS-FOR-TACIT.md`.

## 5. Static analysis

Slither 0.11.x (102 detectors) reports 43 results. One more (missing-zero-check) was fixed. All 43 are justified in
`docs/SECURITY.md` §2:

| Detector | Count | Summary of justification |
|---|---|---|
| arbitrary-send-erc20 / -permit (High) | 3 | The `from` address signed exactly this action under EIP-712 (chain and contract bound), with a fee cap, a single-use nonce and a deadline |
| reentrancy-no-eth (Medium) | 1 | The only external call in the constructor goes to Tacit's immutable pool, which calls back only `decimals()`/`MINTER()`; `nonReentrant` |
| divide-before-multiply (Medium) | 1 | The bounty check compares the fees as actually charged; prices move in 0.01 TAC steps, so it's exact |
| unused-return (Medium) | 1 | Only 2 of the 6 `assets()` fields are needed |
| reentrancy-benign / -events (Low) | 6 | External parties are immutable Tacit contracts, our token, or permits; every path is guarded |
| timestamp (Low) | 6 | A 7-day deadline and user-chosen signature deadlines; a few seconds of skew don't matter |
| assembly (Info) | 3 | EIP-1153 `tload`/`tstore` |
| naming-convention (Info) | 22 | `UPPER_CASE` immutables, deliberately |

## 6. Adversarial review of the gasless paths

A separate reviewer with a fresh context tried to break `createLaunchBySig`, `mintBySig`, `refundBySig` and the
activator. It found no Critical, High or Medium issues, and 4 Low and 5 Info:
- **Fixed:** L-1, the graduation bounty now goes to the gas payer; L-2, `cancelNonce`; I-1, EIP-7702 signers via
  ECDSA-first.
- **Accepted, with mitigations:** L-3, L-4, I-2, I-3, I-4.
- **Accepted with monitoring** (owner's decision): I-5, squatting on the 25 v0 launch slots. The monitor alerts on it.

The full table and the failed attacks are in `docs/SECURITY.md` §5. All 28 tests are in `contracts/test/Adversary.t.sol`.

## 7. Where we'd look first

1. `_graduate()`: rounding of `minSharesOut` and `tacToPool` against Tacit's unit scale (1e10), and anything that could make
   the 525th mint revert forever (a stuck launch, which then refunds after the deadline).
2. The refund math: pro-rata rounding, and whether a sequence of refunds can ever drain more than was paid in.
3. The token lock (`_beforeTokenTransfer`): any route into Tacit's pool, or between holders, before `unlocked`.
4. EIP-712 structs and typehashes against the encoders, especially the nested `LaunchAuth(LaunchParams)`.
5. The activator's transient tip accounting while a router recipe is running.
6. Whether any Tacit admin action can block graduation or freeze escrowed TAC.

## 8. Not verified (known gaps)

1. The private flows end to end with real SP1 proofs: the relay settling a TAC unwrap into a recipe escrow. On the fork,
   the escrow was funded directly.
2. The Tacit relay's policy for TAC exits that call our contracts, and its fees for new tokens (questions Q4, Q5 and Q8).
3. Private trading on the AMM after graduation, and turning a wrap into a note after graduation.
4. The real `createNextGen`. Retirement was simulated with a storage write.
5. Permit2's interaction with escrowed TAC was checked by reasoning plus one fork test, not by a live attack.
6. The Treasury Safe and its signers aren't deployed or named yet (on the local fork, a real Safe v1.4.1 2-of-3 is used).
7. The graduation bounty (all mint fees, 2.625 TAC) covers graduation gas (~400k extra) at up to about 6.0 gwei (SPEC §2.4). Being last is profitable at normal gas prices, so the last mint is raced for (SECURITY §8, L-1). During a gas spike, the last minter
   pays more than the bounty.
8. No prior human audit.
9. Everything that can only be checked on mainnet, and the dust-amount plan for each: `docs/LAUNCH-CHECKLIST.md` §3.
