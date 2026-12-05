# TacForge specification (draft for approval)

**TacForge — built on Tacit. Community project, not official Tacit.**

Status: **r7: r6 plus graduation hardening (G16: a graduation failure can never trap funds) and the trade panel note (§10a).**
Sources: the original brief, the Phase 1 recon (`docs/TACIT-INTEGRATION.md`), and the owner's decisions of 2026-12-04 (Phase 2
direction; fair-mint change). Tacit references are `path:line` in `ref/tacit/` at commit `f8af997f`.

**Δ marks every change from the original brief.** Each one says why it changed.
**⚑ DECISION** marks a choice still open, with a recommendation.

USD figures assume **TAC ≈ $1.25** (CoinGecko $1.30 and The Block $1.22, 2026-12-04). The contracts fix every price in TAC,
so the USD values move with TAC. The TAC constants are re-checked against the live price just before any deployment.

**r7 changes:**
- **Graduation stays automatic** inside the 1,050th mint (§2.4): same transaction, pool created on Tacit's public AMM
  with 262.5 TAC and 10,500,000 tokens at exactly the mint price, LP held by the launch contract forever, token
  transfers unlocked, bounty paid. Nobody needs to call anything afterwards.
- **New G16: a graduation failure can never trap funds.** If pool creation reverts for any reason (AMM paused, Tacit's
  pool retired, anything else), the 1,050th mint no longer reverts. The attempt runs in a self-call, so all its effects
  roll back (nothing unlocked, no approvals left, no bounty), the launch records `soldOutAt` and emits
  `GraduationPending`. Anyone may call `retryGraduation()`; the caller of a successful retry receives the bounty. If the
  launch isn't graduated `GRADUATION_RETRY_WINDOW` (7 days) after selling out, refunds open for every minter through
  the same refund path (full 0.2525 TAC per mint). A retired pool opens refunds at once.
- A graduation attempt needs `GRADUATION_MIN_GAS` (r10: 2,500,000; was 700,000) gas left, so no caller can force a failure by starving it. Sized for Glamsterdam pricing, where a graduation costs about 1.8M gas; any wallet estimate that succeeds therefore graduates (measured on a mainnet fork and on Sepolia, docs/GAS.md).
- Mints after a sell-out revert (`SoldOut`), so G4 holds while pending.
- `RefundsOpened` gains a `graduationFailed` flag. Graduation now costs 485,337 gas for the graduating mint vs 85,044 for
  a normal one (400,293 extra; mainnet fork), so the bounty covers it up to ≈ 6.0 gwei.

**r6 changes (supersede r5 where they differ):**
- **Each mint gives exactly 10,000 tokens** (was 20,000). Supply stays 21,000,000 with the 50/50 split, so there are
  **1,050 mints** per launch. Price unchanged: **0.25 TAC + 1% fee = 0.2525 TAC per mint**.
- **Raise:** 1,050 × 0.25 = **262.5 TAC** of mint price, all into the pool.
- **Bounty = all mint fees:** `GRADUATION_BOUNTY = FEE × MINTS` = 1,050 × 0.0025 = **2.625 TAC**, paid to the sender of
  the graduating (1,050th) mint. (This replaces r5's "fees into the pool less a 1 TAC bounty".)
- **Pool at graduation:** 10,500,000 tokens + **262.5 TAC**. Opening price **0.000025 TAC per token = exactly 0.25 TAC
  per 10,000-token mint, the mint price.** LP shares: isqrt(1.05×10¹⁵ × 2.625×10¹⁰) = **5,250,000,000,000** exactly;
  1,000 locked by the pool, **5,249,999,999,000** held by the launch contract forever.
- **Gas-spike threshold:** graduation costs **400,293** extra gas (mainnet fork: 485,337 for the graduating mint vs 85,044
  for a normal one). 2.625 TAC ≈ 0.0024 ETH covers that up to **≈ 6.0 gwei** (was 2.35): 54× the 30-day median and
  7.0× the 95th percentile.
- **Being last pays:** the last minter pays 0.2525 TAC and receives 2.625 TAC, about +2.37 TAC before gas, so bots will
  race for it (docs/SECURITY.md §8, L-1). Losing that race costs only gas. Nobody else's money moves.
- The `Graduated` event drops its `feesToPool` field. The Treasury still receives only the 20 TAC launch fee.

**r5 changes (final before mainnet; amounts updated by r6):**
- **Fixed price.** Every launch costs exactly **0.25 TAC per mint, plus a 1% fee (0.0025 TAC) = 0.2525 TAC**. The creator
  no longer chooses a price: `price` is removed from `LaunchParams`, its EIP-712 type and `LaunchCreated`. At most
  **131.25 TAC** of mint price was raised per launch (r6: 262.5 TAC).
- ~~Mint fees go into the token's own pool, less a 1 TAC bounty.~~ **Superseded by r6:** all mint fees are the
  graduation bounty. Refunds still return the full 0.2525 TAC per mint.
- **The Treasury receives only the 20 TAC launch fee.** The mint contract no longer holds a Treasury address. Treasury
  purpose: relayer gas, hosting, a bug bounty and future audits. G7 and G15 are reworded.
- ~~Pool at graduation: 131.5625 TAC, 0.238% above the mint price.~~ **Superseded by r6:** 262.5 TAC, exactly the mint price.
- The gasless and private paths stay switched off on mainnet in the site and services (Tacit hasn't answered Q4/Q8). The
  contracts are unchanged there.
- §2.2's options table and §2.4's bounty sizing were written for the old 1–10 TAC price range; they are kept for the
  record, and the r5 numbers above and in §2.1 replace them.

**r4 changes:**
- A graduation bounty (r4: fixed 1 TAC; r6: all mint fees, 2.625 TAC) is paid to the account that sends the graduating mint transaction,
  which is the one paying its gas (§2.4). G15 is reworded to match.
- Adversarial-review fixes: `cancelNonce` on the mint and the factory, and an ECDSA-first signature check so EIP-7702
  wallets work (§6.1). G11 wording clarified.
- Reserved names and tickers: no launch may use the name "Tacit Token", a name containing "TacForge" or "Official", or the
  ticker "TAC", in any letter case.

**r3 changes:**
- Tokens can't be transferred before graduation (G14).
- New guarantee that no individual receives fees (G15).
- The Treasury is an immutable constructor argument, shown on every page.
- New docs: `docs/TREASURY.md` and `docs/V1-IDEAS.md`.
- The LP lock is read through `totalShares`, because the pool has no public LP getter.

**r2 changes:**
- The bonding curve and the anti-snipe caps are replaced by a fixed-size fair mint.
- All mint fees go to the Treasury, 0% to the creator.
- New: a launch fee, a mint deadline, refunds, and one mint per transaction.
- The retirement fallback is deferred to v1.

---

## 1. What TacForge is

A fair-launch launchpad on **Tacit's Ethereum side**. Each launch is a fixed-supply ERC-20 **sold by fixed-size mints at
one TAC price**. When the last mint lands, the launch graduates in the same transaction: the reserved supply and all the
TAC raised go into a new pool on Tacit's AMM (the AMM inside `ConfidentialPool`). That liquidity is locked forever. If a
launch doesn't mint out by its deadline, everyone can get their TAC back.

- **Δ Ethereum only.** The brief preferred Tacit's Bitcoin fair-launch issuance. The owner's decision: our own ERC-20 on Ethereum,
  and all Bitcoin-only recon is cancelled.
- **Δ Fair mint instead of a bonding curve** (the owner, r2). The brief asked for a curve that graduates at 80% sold.
- Tacit contracts we use (Ethereum mainnet):

  | Contract | Address | Cited in |
  |---|---|---|
  | ConfidentialPool | `0x000000000Ed1eabD231Be41d93b719056F7febFC` | `docs/DEPLOYMENTS.md:31`; dapp config `dapp/confidential-deployments.generated.js:13`; `contracts/deployments/1-createx.json:13` |
  | TacitPublicAmm | `0x00000000E36C7EC997CC59DCda9E03673B448119` | `docs/DEPLOYMENTS.md:34` |
  | ConfidentialRouter | `0x000000005dA3E3B73726af3c774Deeb9472D4992` | `docs/DEPLOYMENTS.md:35`; `dapp/confidential-deployments.generated.js:14` |
  | TAC (ERC-20) | `0xA1313eb9f3A445606D9583bcAc3ebeB56a858279` | `docs/TAC.md:135`; `dapp/confidential-deployments.generated.js:18` |
  | WrapTokenTipForwarder | `0x0000007b1d93d72f698A861aA86Ac675D6AF7216` | `docs/DEPLOYMENTS.md:64` |

  **Δ** The brief's fork-test target (`evm-pool.json`) was Tacit's separate ETH-only pool, which has no AMM. The owner's decision: use `ConfidentialPool`.

---

## 2. Economics

### 2.1 The fair mint

| Rule | Value |
|---|---|
| Supply per launch | **21,000,000 × 10¹⁸**, minted once at creation to the launch's mint contract. 18 decimals. In the pool this registers at 8 decimals, scale 10¹⁰ (`ConfidentialPool.sol:1185-1189`) |
| **Tokens per mint (r6)** | **Exactly 10,000.** `mint(to)` has no amount parameter. 1,050 mints per launch |
| Mints per address | Unlimited, in separate transactions |
| **Δ Mints per transaction** | **One per launch per transaction**, enforced with EIP-1153 transient storage (not `tx.origin`). Without this, a contract could call `mint` in a loop and "one mint per call" would mean nothing. Side effect: a relayer can't batch several users' mints into one transaction |
| **Mint price (r5)** | **`PRICE = 0.25 TAC` per mint, a constant: the same for every launch and every minter.** The creator has no price choice. 0.25 TAC and the fee are multiples of 10¹⁰ wei, so every pool amount is exact (`docs/TAC.md:141-142`). Max raise per launch (r6): 1,050 × 0.25 = **262.5 TAC** (≈ $328) |
| Mint fee | **1% of `PRICE`, charged on top: `FEE = 0.0025 TAC`.** A minter pays **0.2525 TAC** |
| **Fee recipient (r6)** | **The graduation bounty.** Fees stay in the launch contract until graduation; then all 2.625 TAC go to the sender of the graduating mint, which pays the graduation gas (§2.4). Creator 0%, team 0%, Treasury 0% of mint fees (G15) |
| **Transfers during the mint (r3)** | **None.** Before graduation a token can only move out of the mint contract (a mint) or back into it (a refund). The lock lifts automatically and permanently at graduation (G14). Disclosure on the mint page: **"Tokens unlock at graduation."** |
| Selling back during the mint | **None.** The mint contract has no sell or redeem function, except refunds after a failed launch (§2.4) |
| Launch fee | **20 TAC (≈ $25)**, paid by the creator at `createLaunch` straight to the Treasury. ⚑ Recommendation: non-refundable, because it is an anti-spam fee and not part of any minter's money |
| Mint deadline | **7 days** after creation. Mints are accepted while `block.timestamp ≤ deadline` |
| Gasless | The mint works through both no-ETH paths (§6): a Tacit relay exit plus our activator, or a signed message |

**Δ No per-person cap.** It can't be enforced. Anyone can split funds across fresh addresses, and private buyers arrive
through Tacit's router from one-shot escrow addresses created per exit (`ConfidentialRouter.sol:953-956`, `:986-1036`).

### 2.2 Supply split: two options

*(Historical, r2: chose option A. The numbers below assume the old 8 TAC price and 20,000-token mints; for r6 see the summary at the top.)*

Mint count = minted supply ÷ 20,000. It must divide evenly, and both options do.

| | **A. 50/50 (recommended)** | B. 80/20 |
|---|---|---|
| Minted supply | 10,500,000 | 16,800,000 |
| Mints (`MINTS`) | **525** | **840** |
| Reserved for the pool | 10,500,000 | 4,200,000 |
| Price for exactly $5,000 raised | 7.619 TAC per mint | 4.762 TAC per mint |
| **Proposed `PRICE` (rounded)** | **8 TAC per mint** (a minter pays 8.08) | **5 TAC per mint** (a minter pays 5.05) |
| Price per token at mint | 0.0004 TAC | 0.00025 TAC |
| TAC raised, which seeds the pool | 4,200 TAC ≈ **$5,250** | 4,200 TAC ≈ **$5,250** |
| Treasury fees per launch | 42 TAC ≈ $52.50 | 42 TAC ≈ $52.50 |
| Pool at open | 10.5M tokens + 4,200 TAC | 4.2M tokens + 4,200 TAC |
| Opening price vs mint price | **1.00×** (0.0004 TAC) | **4.00×** (0.001 TAC) |
| Fully diluted value at open | 8,400 TAC ≈ $10,500 | 21,000 TAC ≈ $26,250 |
| If every minter sells everything into the pool, they get back | 2,100 of 4,242 TAC paid | 3,360 of 4,242 TAC paid |
| Risk-free profit for one wallet that mints out the whole launch | **None.** The pool opens at its cost | **≈ 1,040 TAC (≈ $1,300).** It sells 4.2M tokens into the new pool for 2,100 TAC against 1,060 TAC of cost, and keeps 12.6M tokens at cost |

**Recommendation: A, 50/50.**
- In B, the pool opening at 4× the mint price is a guaranteed arbitrage. The rational play is for one bot to send all 840
  mints, as 840 transactions within a couple of blocks, take about $1,300 for free, and hold 60% of the supply. That is the
  opposite of a fair mint.
- In A, a mint costs exactly what the pool will pay for it, so there is nothing to race for. Minters are betting on demand
  after launch, not on a guaranteed gain at graduation.
- What A gives up: the "minted at 4× below listing" story, and a smaller exit for minters, since the same 4,200 TAC of
  depth faces 10.5M minted tokens instead of 16.8M.

### 2.3 Mints-per-block cap: recommended against

⚑ **Recommendation: no per-block cap.**
- **It doesn't change who gets the slots.** With a cap of N mints per block, each block's N slots go to the highest
  priority fees, which means bots. Normal users get reverted transactions they still pay gas for. Gasless relayers simulate
  first and would simply refuse, so those users get "try again" messages.
- **Under 50/50 there's nothing to race for** (§2.2), so the bot pressure a cap would fight is mostly gone.
- **The only real benefit is time.** It would stretch a whale's mint-out so the market can see it. One-per-transaction
  already means 1,050 separate transactions (r6), an estimated 110M gas including each transaction's base cost, or about 3 blocks.
- If you choose B anyway, I would add a cap of **5 mints per block**. That is at least 168 blocks, about 34 minutes, for a full mint-out.

### 2.4 Graduation, fees and refunds

**Graduation** happens automatically and atomically, **inside the transaction of the last mint**.
1. The last mint sets `graduated = true`, which lifts G10.
2. **(r6)** It pays **`GRADUATION_BOUNTY` = all the escrowed fees (1,050 × 0.0025 = 2.625 TAC)** to **the account that
   sent the graduating transaction**, because that account pays the graduation gas:
   - `mint(to)`: the caller;
   - `mintBySig`: the relayer, which therefore charges that much less;
   - the router path: the recipe escrow, which sweeps the bounty to the user, who in turn tipped the activator bot enough
     to cover the gas.
3. **(r6)** It calls `TacitPublicAmm.createPairAndAddLiquidityPublic(token, TAC, 30, …)` with `RESERVE` tokens and
   **`MINTS × PRICE` = 262.5 TAC**, and `to = the mint contract`. Nothing goes to the Treasury. The pool opens at
   262.5 / 10,500,000 = 0.000025 TAC per token: exactly 0.25 TAC per 10,000-token mint, the mint price.

Why automatic, rather than a separate `graduate()` call:
- Normally there is no "minted out but not graduated" state at all. **r7 (G16):** if the AMM add reverts, the launch
  enters `GraduationPending` instead: funds stay in escrow, anyone can `retryGraduation()`, and after 7 days refunds
  open. (Before r7: the last mint reverted with it, the launch stayed one mint short and
  becomes refundable at the deadline.
- Cost: the last minter's transaction carries the graduation gas, **400,293 gas** on top of a normal 85,044-gas mint
  (r6 mainnet fork, `test_fork_graduationGasIsCoveredByTheBounty`). **The 2.625 TAC bounty covers it** up to ≈ 6.0 gwei,
  so a launch can't stall at 1,049 of 1,050.
- **How the bounty was sized (r4, 2026-12-04; r6 sets it to all mint fees, see the r6 summary):**
  - Gas: ~388k extra gas for graduation (fork gas report, r4 code: 470.7k for the last mint, including the bounty transfer, vs 82.9k for a normal one).
  - Gas price: 30 days of mainnet fee history (64-block samples once a day), base fee plus median tip:

    | Percentile | 25th | Median | 75th | 90th | 95th | 99th |
    |---|---|---|---|---|---|---|
    | gwei | 0.06 | 0.11 | 0.19 | 0.44 | 0.85 | 18.7 |

  - Price: Tacit's own TAC/cETH pool, about 1,094 TAC per ETH (`TacitPublicAmm.quoteSwap`).
  - (r4) 1 TAC ≈ 0.000914 ETH, which pays for 388k gas at up to **≈ 2.35 gwei**: 21× the median and 2.8× the 95th percentile.
  - r6: the bounty *is* the fees, `FEE × MINTS` (a test checks it equals 2.625 TAC and is 10¹⁰-aligned).
  - r6: the bounty (2.625 TAC) is about 10× what the last minter pays (0.2525 TAC), so the 1,050th mint is raced for.
    That changes who sends it, not what anyone else gets (docs/SECURITY.md §8, L-1).
  - r6: during a gas spike above about **6.0 gwei** (r4: 2.35), the last mint can cost more than the bounty. The spike in the hours before
    this was sized (18–300 gwei) is an example. The UI warns the last minter.

**Refunds** (⚑ recommendation: refund the full amount, including the fee):
- **Refund mode opens** when either condition holds:
  - the deadline has passed and the launch hasn't minted out; or
  - (**Δ**) Tacit's pool has been retired (`ConfidentialPool.successor() != 0`, `ConfidentialPool.sol:553`) before graduation.
    Graduation could never succeed after retirement, because adds stop (`ConfidentialPool.sol:1482`).
- `openRefunds()` can be called by anyone. It latches refund mode and emits an event. After that, `mint` reverts for good.
- `refund(amount)`: the caller returns `amount` tokens (any amount, so split or transferred holdings also work) and receives
  `amount × 1.01 × PRICE ÷ 10,000` TAC (r6), rounded down. Returned tokens stay in the mint contract forever. Supply is
  unchanged, so G1 holds.
- **Why refund the fee too:** a failed launch then costs minters nothing but gas. (r5: the fees never go to the Treasury
  at all; on success they deepen the token's own pool.)
- Solvency: escrowed TAC = `minted × 0.2525 TAC`. Every minted token redeems at the same rate, rounded down, so the
  escrow always covers every refund. Rounding dust stays in the contract.
- Before graduation every minted token stays at the address it was minted to, because G14 blocks transfers. So every
  minter can refund. Tokens sent straight to the mint contract with a plain `transfer`, instead of through `refund`, are
  not paid out. The UI never does this.

---

## 3. Guarantees (each gets at least one test)

| # | Guarantee | Enforced by |
|---|---|---|
| G1 | Supply is exactly 21,000,000 per launch, and no one can ever mint more | The token mints once, in `initialize` (r10; was its constructor), to the mint contract. `initialize` runs once per clone, only from the factory, in the launch's creation transaction; the implementation is locked at deploy. There is no `mint`/`burn` function and no owner |
| G2 | No presale and no team allocation. Every mint gives the same 10,000 tokens (r6) for the same price, the creator included | The whole supply goes to the mint contract. `mint(to)` takes no amount, and there is no privileged path |
| G3 | No admin powers over a launched token: no pause, blacklist, tax, upgrade or fee change | No owner or roles in the token or mint contract. Constants are immutable. **r10: each launch is a pair of EIP-1167 clones**: 45 bytes of code each, with the implementation's address inside that code. No upgradeable proxy: no admin, no implementation slot, nothing can repoint them |
| **G4 (r2)** | **Mints never exceed `MINTS`, and the escrow always covers every refund** | A counter plus the graduation latch. Invariant: before graduation, `TAC.balanceOf(mint) ≥ outstandingMintedTokens × 1.01 × PRICE ÷ 20,000` |
| G5 | Graduation is automatic, atomic and happens exactly once, and the pool opens at exactly `MINTS × PRICE ÷ RESERVE`: the mint price (r6: 262.5 TAC ÷ 10,500,000 tokens) | It happens inside the last mint, behind a one-way flag |
| G6 | Liquidity can never be withdrawn | LP shares are credited to the mint contract (`ConfidentialPool.sol:1503`). It never calls `removeLiquidityPublic*`, `approveLpOperator` or `shieldShares`, and only the owner or its approved operator can remove (`TacitPublicAmm.sol:150-189`; `ConfidentialPool.sol:1603-1612`) |
| G7 | The only funds the TacForge team can touch are in the Treasury, owned by a multisig | The Treasury is the only contract with an owner. **(r5) It receives only the 20 TAC launch fees**, and can withdraw its own balance and nothing else. Its address is an immutable constructor argument of the factory; launch contracts hold no Treasury address |
| **G8 (r2)** | **Every mint transfers exactly 10,000 tokens (r6), at most once per launch per transaction** | A constant mint size plus an EIP-1153 transient flag. **Δ** This replaces the brief's anti-snipe caps |
| G9 | Reentrancy guards on every state-changing external function; no `tx.origin` | Solady `ReentrancyGuard`. A test checks the bytecode for `ORIGIN` |
| G10 | Until graduation the token can't be deposited into `ConfidentialPool`. The block lifts automatically at graduation and can never come back | §4.2 |
| G11 | No TacForge contract implements EIP-1271, so none can sign or authorise for anyone. (The gasless paths do *accept* ERC-1271 signatures from contract wallets; §6.1) | TAC gives Permit2 a standing allowance from every holder (`docs/TAC.md:150-152`) |
| G12 | Gasless paths are non-custodial. A relayer can't change the action, raise its fee above the signed cap, or keep the user's funds | EIP-712 signatures bind the action, the fee cap and a deadline (§6) |
| **G14 (r3)** | **Tokens can't be transferred before graduation**, except from the mint contract (a mint) or to it (a refund). The lock lifts automatically and permanently at graduation, with no admin and no way to re-lock | The token's `unlocked` flag can only be set to `true`, by its own mint contract, inside graduation. No function sets it back |
| **G15 (r6 wording)** | **No individual, including the creator or the TacForge team, receives fees, except the graduation bounty that pays for graduation gas: all the mint fees (2.625 TAC), to whoever sends the graduating mint. The mint price goes into the token's locked pool; the 20 TAC launch fee goes to the community treasury** | The factory pays the launch fee to its immutable `TREASURY`. The launch contract has no Treasury address: at graduation it pays `GRADUATION_BOUNTY = FEE × MINTS` once, to the sender of the graduating mint transaction, and puts `PRICE × MINTS` into the pool. TAC sent to the contract any other way stays there forever (it can't move the price; docs/SECURITY.md §8, I-1). There is no creator fee field, and relayer fees are gas reimbursements paid by the user who signed for them (§6) |
| **G16 (r7)** | **A graduation failure can never trap funds.** If creating the pool reverts at the sell-out, the last mint still succeeds; the launch is `GraduationPending`; anyone can retry; if it isn't graduated within 7 days of selling out (or Tacit retires its pool), every minter can refund in full. No owner, Treasury or admin function can ever move escrowed TAC or reserved tokens: they leave only into the pool at graduation, as the bounty to whoever paid for a successful graduation, or to minters through refunds | `_tryGraduate` runs `graduateSelf()` in a try/catch self-call, so a revert rolls back every effect of the attempt. `retryGraduation()` is permissionless; `_failure()` opens refunds when `soldOutAt + GRADUATION_RETRY_WINDOW` has passed. `graduateSelf()` only accepts calls from the launch itself. Tests: `test/Graduation.t.sol`, `invariant_G16_graduationFailureNeverTrapsOrLeaksFunds`, `test_fork_G16_failedGraduationThenRetryOnTheRealAmm` |
| **G13 (r2)** | **Failed launches refund.** After the deadline, or after Tacit retires its pool, without a mint-out: anyone can open refunds, every holder can return minted tokens for the full TAC paid including the fee, and nothing can mint again. No admin | §2.4 |

---

## 4. Contracts

Foundry, Solidity ≥ 0.8.28 (needed for transient storage; mainnet supports EIP-1153), Solady primitives, **no upgradeable
proxies**, all parameters immutable.

**r10: clones (Glamsterdam-proof).** Under Glamsterdam's state pricing (EIP-8037), deploying a full mint contract and
token in every launch cost 19.5M gas on Sepolia. Now `TacForgeMint` and `TacForgeToken` are deployed once, as
**implementations**, and each launch is two **EIP-1167 clones** of them (45 bytes each; `src/lib/EIP1167.sol`):
- Settings shared by every launch (TAC, Tacit's pool and AMM, the factory) are immutables in the implementations' code.
  Per-launch values (token, name, ticker, creator, deadline, token asset id) are set by `initialize`.
- `initialize` can be called only by the factory (`OnlyFactory`) and only once (`AlreadyInitialized`). The factory calls
  both in the same transaction that creates the clones, so there is no window in which anyone else could.
- The implementations set `initialized = true` in their constructors, so they are **locked**: nobody, not even the
  factory, can initialise them. They hold no launch, no tokens and no TAC.
- The factory's constructor refuses implementations that aren't wired to exactly its own address, TAC, pool and AMM, or
  that aren't locked. A clone made outside the factory can't be initialised (`OnlyFactory`) and isn't a launch (`isLaunch`).
- Deploy order: Treasury, mint implementation, token implementation, factory (its address is predicted from the
  deployer's nonce and checked), activator. Each is under 16,777,216 gas under both rule sets (docs/GAS.md).

### 4.1 `TacForgeFactory` (v0: capped; see §8)
- `createLaunch(LaunchParams p)`:
  - takes the 20 TAC launch fee and sends it to the Treasury;
  - (r10) clones the mint and token implementations, initialises the token (it mints its whole supply to the mint
    clone), then initialises the mint clone, which checks it holds the whole supply and registers the token in
    `ConfidentialPool` with `registerWrappedAuto(token, 0)`.
    That call is permissionless (`ConfidentialPool.sol:1180-1190`), our 18-decimal token passes it (`ReflectionLib.sol:504-528`),
    and the fork test confirms registration on the real pool. No one can register the token first, because registration
    needs code at the address.
- `createLaunchBySig(...)`: the gasless path (§6). Anyone may submit it. The creator signs a nested EIP-712 `LaunchAuth`
  containing the `LaunchParams` (name, ticker, URI; r5: no price), so wallets show exactly what is being launched. A name equal to
  "Tacit Token" in any letter case is rejected.
- `LaunchParams`: name (≤ 32 bytes), ticker (≤ 11 bytes), metadata URI. (r5: no price; every launch uses `TacForgeMint.PRICE`.)
- **Reserved (r4), a fixed list with no admin, ignoring letter case:** the name "Tacit Token", any name containing
  "TacForge" or "Official", and the ticker "TAC". `isReservedName` and `isReservedSymbol` are public views, so the UI shows
  the same rule.
- Records `isLaunch[mint]` and emits `LaunchCreated(...)` with everything shown in the launch flow.
- No owner. v0 constants: `MAX_LAUNCHES = 25`, the 20 TAC launch fee, the Treasury address and the Tacit addresses.

### 4.2 `TacForgeToken`
- Solady `ERC20`, 18 decimals. (r10) An EIP-1167 clone, created by the factory and initialised once, by the factory, in
  the same transaction: it mints 21M to its mint contract and records it as `MINT`. **No mint, no burn, no owner, no hooks other than G10 and G14.**
- **G14 rule (r3):** until `unlocked`, every transfer must have `from == MINT` or `to == MINT`. `unlock()` can only be called
  by `MINT`, and `MINT` calls it once, at the start of graduation. Nothing can set it back.
- **G10 rule:** before each transfer, if `to == CONFIDENTIAL_POOL` and `!mint.graduated()`, revert `PrivateTransfersLockedUntilGraduation()`.
  - Why this catches every deposit: every way into the pool ends with the pool pulling the token to itself, `safeTransferFrom(msg.sender → pool)`
    (`ReflectionLib.sol:456-475`). That covers a direct `wrap` (`ConfidentialPool.sol:1270-1310`), the public AMM
    (`TacitPublicAmm.sol:245-253`), the router, and `WrapTokenTipForwarder` (`WrapTokenTipForwarder.sol:114-138`).
  - No one can fund a TOKEN/TAC pool before graduation, so graduation's add always takes the founding branch
    (`TacitPublicAmm.sol:128-141`).
- **Why it wraps and trades after graduation:**
  - registration accepts a plain external ERC-20 (`ReflectionLib.sol:516-524`);
  - escrow and payout work (`ReflectionLib.sol:456-475`, `:421-440`);
  - pair creation needs only both assets registered (`ReflectionLib.sol:594`);
  - public and private swaps share the same reserves (`TacitPublicAmm.sol:195-216`; `docs/BUILD-A-TACIT-DAPP.md:707-719`).
  - It must not expose a `MINTER()` that returns the pool (`ReflectionLib.sol:517-519`).
- `_givePermit2InfiniteAllowance()` returns `false`. EIP-2612 `permit` is supported. `name()` is set by the creator and is never "Tacit Token".
- **No trading elsewhere before graduation (r3):** G14 makes outside markets, for example on Uniswap, impossible during the mint.

### 4.3 `TacForgeMint` (one per launch)
- Constants (r6): `PRICE = 0.25e18`, `FEE = PRICE / 100`, `MINT_SIZE = 10,000e18`, `MINTS = 1050`, `RESERVE = 10,500,000e18`,
  `GRADUATION_BOUNTY = FEE × MINTS = 2.625e18`. Immutables: `TOKEN`, `DEADLINE`, `CREATOR`, `FACTORY` and the Tacit addresses. No Treasury address.
- `mint(to)`:
  - checks it isn't graduated, not refunding, `now ≤ DEADLINE`, the Tacit pool isn't retired, and this is the transaction's first mint of this launch;
  - pulls `PRICE + FEE` TAC from `msg.sender`;
  - sends 10,000 tokens to `to`;
  - `minted += 1`, and if `minted == MINTS`, graduates (§2.4).
- `mintBySig(to, auth, permit)`: the gasless path for holders of public TAC (§6).
- `openRefunds()` and `refund(amount)`: §2.4.
- Holds the graduated LP forever. No function moves LP shares.
- No owner, not upgradeable, no EIP-1271, no `tx.origin`.

### 4.4 `Treasury`
Solady `Ownable`. Its owner is the multisig address given at deploy. Its address is passed to the factory as an immutable
constructor argument, then on to every mint contract. The web app shows it on every token and mint page. Plans, signers and
spending reporting are in `docs/TREASURY.md`. `withdraw(token, to, amount)` is `onlyOwner`, and the
owner can be rotated by the owner. It has **no** power over any launch.

### 4.5 `TacForgeActivator`
A permissionless helper that runs a Tacit `exitAndExecute` recipe and pays the recipe's TAC tip to whoever runs it (§6.2).

---

## 5. Privacy model (what the UI must say)

- **During the mint:** a mint can be *paid for* privately. A TAC note exits through `ConfidentialRouter.exitAndExecute` to
  a one-shot escrow, which calls `mint` (`ConfidentialRouter.sol:953-956`). **r2:** every mint is identical (r6: 10,000 tokens
  for `1.01 × PRICE`), so a mint reveals no size, only that one more mint happened. The tokens land at the address the
  minter chose, so a fresh address is recommended. **Tokens can't move or be made private until graduation** (G10, G14).
  Disclosure: **"Tokens unlock at graduation."**
- **After graduation:** trading is private by default through Tacit's confidential AMM (`route`, relayed with the fee inside the proof).
- **Always public:** mint count, refunds, AMM reserves and their changes. Whoever proves an op sees its witness
  (`docs/BUILD-A-TACIT-DAPP.md:1345-1371`).

---

## 6. Gas in TAC: no ETH for minters and creators

- Tacit's relay settles TAC-fee ops with the fee inside the proof (`docs/BUILD-A-TACIT-DAPP.md:1304`, `:1310`).
- `TacitGasRelay` only calls targets allowlisted at deploy (`TacitGasRelay.sol:177`), so it can't call TacForge.
- Tacit's relay only auto-activates ETH exits (`worker-relay/src/lib/exit-activate.js:81-84`).

So TacForge adds two non-custodial paths:

### 6.1 Public TAC in a wallet, no ETH
`createLaunchBySig`, `mintBySig` and (**r3**) `refundBySig` take an EIP-712 signature over the exact action, a `maxRelayerFee` in TAC and a
deadline, plus an EIP-2612 `permit` (on TAC, or for `refundBySig` on the launch token, where the relayer's fee comes out of the refund). Anyone may submit. The relayer's fee, at most the signed cap, goes to
`msg.sender`. Nonces are used once.

- **Signatures (r4):** checked as plain ECDSA first, then ERC-1271 if the signer has code (`src/lib/SigCheck.sol`). An EOA
  with an EIP-7702 delegation can therefore still sign with its own key. Malleable re-encodings can't be replayed,
  because the nonce is spent the first time.
- **Nonces (r4):** `MintAuth` and `RefundAuth` share one nonce space per launch, and `LaunchAuth` has its own in the factory.
  The UI uses random 256-bit nonces.
- **Cancelling (r4):** `cancelNonce(nonce)` on the mint or the factory burns a nonce before anyone relays it. A user with
  no ETH can't send that transaction, so the UI signs with a **15-minute deadline** by default.
- **Front-running:** anyone who sees the signed payload can submit it first, but only exactly as signed, and with a fee no
  higher than the cap. The relayer can submit privately to avoid losing gas this way.
- **Relayer fee:** the relayer charges its real gas cost plus a margin, never more than `maxRelayerFee`. On the last (1,050th)
  mint it charges up to 2.625 TAC less, because it receives the graduation bounty.

### 6.2 Private TAC (a note in the pool), no ETH
1. The user builds an `unwrap` of a TAC note to `escrowAddressFor(recipe)`, with Tacit's relay fee in TAC inside the proof
   (`worker/src/confidential-settle.js:69-100`).
2. The recipe approves TAC, calls `createLaunch(...)` or `mint(to)`, then pays a TAC tip to `TacForgeActivator`.
3. Anyone calls `TacForgeActivator.activate(recipe)`, which calls `router.activateExit(recipe)`
   (`ConfidentialRouter.sol:1060-1066`) and pays the tip to its caller.
4. If nobody activates, `reclaimExit` returns everything after the deadline (`ConfidentialRouter.sol:1089-1100`).

The last mint's gas includes graduation, and creating a launch deploys two contracts. Both are paid in TAC on these paths.

---

## 7. Pool replacement

**Finding:** `ConfidentialPool.successor()` is a public, set-once pointer (`ConfidentialPool.sol:553`, `:1125-1150`). After
retirement, removals stay open (`:1510-1517`; `docs/DEPLOYMENTS.md:352-357`), but adds and swaps stop (`:1482`, `:1552`).

**v0 (the owner, r2): the fallback market is deferred to v1.** In v0:
- **Before graduation:** retirement opens refunds immediately (G13). Minters get everything back.
- **After graduation:** the locked liquidity stays in the retired pool. It can no longer trade there, and v0 has no way to
  move it. **This is a disclosed risk.**

**v1 (after a human audit; see `docs/V1-IDEAS.md`):** a permissionless `retire()` that moves the locked LP into a public fallback market inside the
mint contract, with no withdrawal function. Migrating to the successor pool stays an open question for Tacit
(`docs/QUESTIONS-FOR-TACIT.md` Q1–Q3).

---

## 8. Rollout

- As far as the repo shows, no testnet runs Tacit's `ConfidentialPool`. Tacit's Sepolia mirror is the ETH-only
  `TacitEvmPool` (`docs/DEPLOYMENTS.md:318-323`).
- **Phase 3 = capped mainnet beta.** A `v0` factory with `MAX_LAUNCHES = 25` and the fixed 0.25 TAC price, so at most
  262.5 TAC is raised per launch (r6). No admin key, no pause.
- **r5 audit status (the owner's decision, 2026-12-04):** v0 goes to mainnet **AI-reviewed, not human-audited**. The site says so.
- **v1:** no launch cap, the retirement fallback. Recommended only after a **human** audit.
- **Never deploy without the owner's explicit go-ahead.** Scripts read `.env`. Keys are never hardcoded or printed.

---

## 9. Testing bar (Phase 2)

- **Unit:** at least one test per guarantee G1–G13, including:
  - every mint gives exactly 10,000 tokens;
  - a second mint in the same transaction reverts;
  - the mint count never exceeds `MINTS`, and mint number 526 reverts;
  - graduation happens exactly once, in the last mint;
  - the pool's opening reserves and price equal the spec;
  - nothing can mint after graduation, after the deadline, or in refund mode;
  - refunds return TAC to every minter (many minters, including transferred and partial holdings);
  - retirement opens refunds;
  - G14: a transfer before graduation reverts (to anyone, including Tacit's pool and its public AMM); refunds still work;
    transfers work after graduation; nothing can re-lock;
  - G15 (r5): mint fees land in the pool, the Treasury receives only the launch fee, and the creator receives nothing.
- **Fuzz:** mint math (any number of mints at the fixed price: exact amounts, the fee and alignment), the transfer
  lock (random sender, receiver and amount before and after graduation), refund math (any sequence of mints, transfers and partial refunds: no one gets more than they paid per token,
  the escrow never goes short, and everyone can refund); graduation at any time in the window.
- **Invariant:** supply constant (G1); `minted ≤ MINTS` (G4); escrow solvency before graduation (G4); a single graduation (G5);
  (r5) the Treasury only ever holds the launch fee, and a graduated pool holds exactly 262.5 TAC (G15, r6).
- **Mainnet fork** against the real `ConfidentialPool`, `TacitPublicAmm` and `ConfidentialRouter`:
  - create → 1,050 mints → a deposit into the pool before graduation reverts (G10) → the last mint graduates into the real AMM
    → the pool's reserves equal the spec → a public swap → a `wrap` after graduation succeeds.
  - **Router call shape:** TAC is minted to a recipe escrow by impersonating the pool (TAC's `MINTER()` is the pool,
    `docs/TAC.md:135-137`). Then `TacForgeActivator.activate(recipe)` runs `mint` through the real router.
  - **Retirement:** the pool's `successor` slot is set with `vm.store`. Then minting stops and refunds open.
- **Not in Phase 2 (Δ):** end-to-end private swaps, which need real SP1 proofs (decision 6, asked of Tacit).
- At least 95% line and branch coverage. Slither clean, or each finding justified in `docs/SECURITY.md`.

---

## 10. Rug-check panel (reads live chain state; never a hard-coded PASS)

For each launch:
- `totalSupply == 21M`, and the mint contract held the whole supply at creation;
- no owner function;
- the code hashes match the factory's, and `isLaunch[mint]` is true;
- `PRICE`, `MINTS`, `minted`, `DEADLINE` and the refund state;
- the escrow covers outstanding refunds;
- `graduated` and the G10 lock;
- after graduation: `pools(poolId).totalShares == mint.lpShares() + 1000`. The pool has no public getter for one owner's
  shares (`lpShares` is `internal`, `ConfidentialPool.sol:450`), so this shows that every removable share belongs to the
  mint contract, whose code has no path that removes or shields them (`TacitPublicAmm.sol:150-189`,
  `ConfidentialPool.sol:1603-1612`). It also checks there is no LP operator;
- the transfer-lock state, and (r5) that `PRICE` and `FEE` are the fixed 0.25 TAC and 0.0025 TAC;
- `ConfidentialPool.successor()`.

A check that can't be read shows "unknown", never "pass".

---

## 11. Risk notice (footer and launch flow)

- Tacit's security reviews were done by AI models, and none lists a human audit firm (`audit/AUDITS.md:3-7`). TacForge v0 is
  **AI-reviewed, not human-audited** (r5); the footer links the AI audit and `docs/SECURITY.md`.
- Private transfers unlock at graduation. Mint and refund activity is public.
- No ETH needed: gas is paid in TAC to whoever relays.
- If Tacit retires its pool after a token graduates, that token's locked liquidity stops trading. v0 can't move it.
- Prices are in TAC, so USD values move with TAC.
- Site copy (r5): **"0% to creators. 0% to the team."**, then: mint fees go into each token's own pool; the 20 TAC launch
  fee funds the community treasury.
- Footer: "TacForge — built on Tacit. Community project, not official Tacit." Contract addresses, the Treasury address,
  GitHub and audit links.
- Never TacPad's name, copy or visuals.

---

## 12. Later: Bitcoin-born tokens (not in v0/v1)

Tacit's canonical ERC-20 has no transfer hook (`CanonicalBridgedERC20.sol:42-113`), so G10 can't apply to it. Bitcoin-born
launches would need a different defence against an early-founded pool. That is a separate spec.

---

## 13. Out of scope for Phase 2

The web app, the public API and MCP server (Phase 4), the activator and relayer bots (Phase 3), and deployments.

---

## 10a. Trade panel (r7)

The token page's buy/sell panel is **a front end to Tacit's public AMM only** (`TacitPublicAmm.swapPublic`, exact-in
with a minimum out and a deadline). The user's wallet sends the swap straight to Tacit's AMM; TacForge has no router,
holds no funds during swaps, and takes 0% of trades. Only Tacit's pool fee (30 bps for TacForge pools) applies.
