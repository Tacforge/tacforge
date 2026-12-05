# TacForge × Tacit: integration recon (Phase 1)

Status: **recon only, no code.** This document decides the architecture. Nothing below has been built.

- Tacit source read: `github.com/z0r0z/tacit` at commit `f8af997f` (2026-12-05), cloned to `ref/tacit/`.
- References are `path:line` inside that clone, so `SPEC.md:316` means `ref/tacit/SPEC.md` line 316.
- "Tacit says" means the repo states it. "We read" means our reading of the code, which the Tacit team should confirm.
  Anything we could not settle from the repo is on the [question list](#questions-for-the-tacit-team), not guessed.
- TacForge is "Built on Tacit", a community project. Nothing here implies it is an official Tacit product.

---

## 0. Corrections to the brief

Recon turned up four places where the brief doesn't match the repo. Each one changes something later in this doc.

| Brief says | Repo says | Effect |
|---|---|---|
| Read `SPEC.md` §3.10 "shielded pool" | §3.10 is the **Bitcoin-native** shielded pool (Halo2, envelopes `0x6C`/`0x6D`, `SPEC.md:439-508`). The Ethereum confidential pool that holds the AMM is §4–§5 (`SPEC.md:512-760`). | We integrate with §4–§5. §3.10 is not on our path. |
| Fork-test against "the REAL deployed Tacit pool (address from `contracts/deployments/evm-pool.json`)" | `evm-pool.json` describes **`TacitEvmPool`**: a separate pool for the native token only, using one Groth16 circuit, with **no AMM** (`docs/EVM-POOL.md:1-13`, `docs/BUILD-A-TACIT-DAPP.md:1193-1199`). The AMM lives in **`ConfidentialPool` `0x000000000Ed1eabD231Be41d93b719056F7febFC`**, from `contracts/deployments/1-createx.json` (`docs/DEPLOYMENTS.md:31-36`). | The fork test should target `ConfidentialPool`, `TacitPublicAmm` and `ConfidentialRouter`. |
| `docs/SPEC.md` (TacForge spec) | No TacForge repo or spec exists yet. `~/tacforge/` was created for this recon. | **We need the TacForge spec file.** The economic rules used below are the ones written in the brief. |
| "Users need no ETH" | True for trading through the relay (below). Creating a launch is an Ethereum transaction (contract deploy plus registration), and a Bitcoin-issued launch also pays BTC fees. | Launch creators need ETH (or BTC). Traders don't. |

---

## 1. Issuance

**Can a third party issue a new fixed-supply asset with zero mint authority, the way TAC was issued?**

**On Bitcoin: yes.** `T_CETCH` (`0x21`) is an ordinary Bitcoin commit/reveal transaction that anyone can broadcast
(`SPEC.md:316-323`). Its fields are fixed at issuance: ticker (1–16 bytes), decimals (0–8) and `mint_authority`. A
`mint_authority` of 32 zero bytes "means supply is fixed forever; TAC is issued this way" (`SPEC.md:310-312`). The issuer can
publish the supply opening `(supply, blinding)` so anyone can check it against the etch commitment, and the reference dapp
does this by default (`SPEC.md:311-312`). The asset id is `SHA-256(etch_txid ‖ vout)` (`SPEC.md:307`). The client builder is
in `dapp/tacit.js`. The indexer parses `mint_authority` and flags `mintable` (`worker/src/index.js:14992-15024`) and serves
openings and disclosures (`worker/src/index.js:32178`, `:32327`).
21,000,000 with 8 decimals is 2.1×10¹⁵ base units, inside the pool's `u64` value range (`SPEC.md:107`).

- **Cost:** Bitcoin network fees for one commit/reveal pair. The repo gives no figure, and we won't invent one.
- **Chain:** Bitcoin.

**On Ethereum: also yes, by a second Tacit-native path.** `CanonicalAssetFactory.etchCanonical` (deployed on mainnet at
`0x0000000042c2D57499Df64BAF81bfA2C6E100535`, `docs/DEPLOYMENTS.md:33`) creates an "EVM-native canonical asset". Its id is
*derived from* its metadata (`sha256("tacit-evm-etch-v1" ‖ chainid ‖ factory ‖ salt ‖ etcher ‖ meta_hash)`), so the id
certifies its own metadata, and the caller chooses its `minter` (`contracts/src/CanonicalAssetFactory.sol:110-172`). Tacit's own dapp
has a "Factory" tab for exactly this (`dapp/confidential-factory-tab.js:1-8`), but it is **switched off on mainnet**: the
dapp config sets `assetFactory: null` (`dapp/confidential-deployments.js:164`) and the tab shows "not deployed on this network"
(`dapp/confidential-factory-tab.js:44-55`). The token is a `CanonicalBridgedERC20`, where only `MINTER` can mint or burn
(`contracts/src/CanonicalBridgedERC20.sol:101-113`). To get zero mint authority, the minter would be an immutable TacForge
contract that mints 21,000,000 once, at creation, and has no other mint or burn path. That is checkable from bytecode.
⚠ **Flag:** every canonical token's `name()` is the constant `"Tacit Token"` (`CanonicalBridgedERC20.sol:69-71`). On
Etherscan, every TacForge launch would read "Tacit Token", which conflicts with our "never official Tacit" rule. → Question Q2.

**A third Bitcoin option, rejected:** `T_PETCH`/`T_PMINT` fair-mint (`SPEC.md:365-368`). Anyone mints a fixed lot for BTC fees
only. There is no TAC price, no curve and no fee, so it can't meet the brief.

**How does a Bitcoin-issued asset reach the Ethereum confidential pool?**

1. Among plain Bitcoin transfers, **only TAC folds into the pool unbound**. Other assets onboard through `T_CXFER_BOUND`, a
   bridge burn, or as AMM/farm/bid outputs (`SPEC.md:338-340`, `SPEC.md:787-788`).
2. The pool needs the asset **registered** before it can trade or exit. A Bitcoin asset's canonical ERC-20 is deployed
   and registered lazily, from metadata the Bitcoin reflection guest proves (`contracts/src/ConfidentialPool.sol:2440-2484`).
3. **We read** that the guest emits that metadata in exactly one place: the **burn-deposit** fold
   (`contracts/sp1/confidential/src/reflect.rs:786-807`). Tacit says a burn-deposit transaction is consensus-valid
   but **non-standard**: ordinary relay refuses it, and "every burn-deposit that has landed" was broadcast through MARA
   Slipstream (`docs/BUILD-A-TACIT-DAPP.md:1011-1018`).
4. Then: reflection folds the burn once it is 24 Bitcoin blocks deep (about 4 h), plus proving time
   (`docs/BUILD-A-TACIT-DAPP.md:905-908`) → `OP_BRIDGE_MINT` creates the note → `unwrap` mints the canonical ERC-20.
5. Liveness depends on someone running the reflection prover (`SPEC.md:828-832`, `audit/AUDITS.md:42-43`).

**Fixed supply on-chain:** the proven metadata is only `(assetId, ticker, decimals, cid)`, with **no supply**
(`reflect.rs:798-804`, `ConfidentialPool.sol:2445-2450`). An Ethereum contract therefore **cannot verify** that a Bitcoin etch
opened to 21,000,000 with zero mint authority. Only an off-chain check of the published opening can (the indexer or our UI).
See [Hard limits](#7-hard-limits).

---

## 2. Liquidity

**Can a new asset get a confidential AMM pool against TAC? Who can create pools?**
**Yes, and anyone can.** Pool creation is permissionless and front-run-proof: a front-run only registers the empty slot,
and the first funder becomes the founder (`ConfidentialPool.sol:1312-1372`, `docs/BUILD-A-TACIT-DAPP.md:745-749`). The
requirements are that both assets are registered (`ReflectionLib.sol:594`) and `feeBps ≤ 1000` (10%,
`ConfidentialPool.sol:143`, `ReflectionLib.sol:595`). A pool is keyed `keccak(lo, hi, feeBps)`, one per pair per fee tier
(`docs/AMM.md:12-13`). Registering an external ERC-20 is also permissionless (`registerWrappedAuto`,
`ConfidentialPool.sol:1180-1190`). Tacit warns that registration is not an endorsement (`docs/BUILD-A-TACIT-DAPP.md:101-106`),
and our UI will say so too.

There are two ways to found a pool:
- **Public:** `TacitPublicAmm.createPairAndAddLiquidityPublic`, one transaction with no proof (`contracts/src/TacitPublicAmm.sol:105-145`
  → `ConfidentialPool.applyPublicAddLiquidity`, `ConfidentialPool.sol:1472-1504`).
- **Private:** `createPairAndSettle` with an `OP_LP_ADD` proof. It can't be relayed, so the founder sends it themselves
  (`docs/BUILD-A-TACIT-DAPP.md:369-370`, `:745-746`).

Public and private trades share one set of reserves, so liquidity added publicly is still traded privately
(`docs/AMM.md:1-5`, `SPEC.md:695`).

**Can LP be made permanently unwithdrawable (the equivalent of burning LP)? Yes, verifiably, through the public path.**
A public add credits shares to `lpShares[poolId][to]` (`ConfidentialPool.sol:1503`). Only `owner`, or an operator `owner`
approved with `approveLpOperator`, can remove them (`TacitPublicAmm.sol:150-189`). If `to` is an immutable TacForge
contract with **no call to `removeLiquidityPublic*` and no call to `approveLpOperator`**, the shares can never leave.
That is provable from bytecode, with no "trust us". The pool also locks `MINIMUM_LIQUIDITY = 1000` shares forever on the first add
(`SPEC.md:631-632`).
The private path (an LP-share *note* sent to an owner nobody can spend) is possible in principle, but proving it to a third
party is awkward. We would not use it.

⚠ **Lineage caveat (hard limit 7.4):** "never withdrawable" combined with pool retirement means the liquidity could be stuck
in a pool where swaps are closed.

---

## 3. Bonding curve: inside the pool, or a public contract?

**It cannot live inside the confidential pool.** The pool's op set is fixed in an immutable SP1 guest: ops 0–34, and any other
code aborts the proof (`SPEC.md:636-670`). The only pricing function is a constant-product curve over *real* reserves,
with `pre = live` and `k_post ≥ k_pre` (`SPEC.md:630`). There are no virtual reserves, no supply-indexed price, no
graduation trigger and no per-pool custom logic. New ops arrive only with a successor pool (`SPEC.md:83-85`, `:959-960`).

That leaves two shapes:

| | **(a) Public curve contract, private access through `exitAndExecute`** | **(b) No curve: launch straight into the confidential AMM** |
|---|---|---|
| How | An immutable Ethereum contract prices buys and sells in TAC. Private users reach it with `ConfidentialRouter.exitAndExecute`: the proof unwraps a TAC note to a one-shot escrow whose recipe the proof commits to, and the escrow calls the curve (`ConfidentialRouter.sol:986-1036`). The relay already accepts `exit` recipes (`dapp/confidential-relay.js:133`; builders `dapp/confidential-router.js:534-707`). The output can be re-wrapped into a note in the same recipe through `WrapTokenTipForwarder.wrapWithTip`, which pulls from its caller (`WrapTokenTipForwarder.sol:114-138`). Recipes can target anything except POOL, the router and the escrow itself (`ConfidentialRouter.sol:1482`). | At launch, 21M tokens plus a creator-supplied TAC seed found the pool. The LP is locked forever at birth. |
| Graduation | Permissionless call → `createPairAndAddLiquidityPublic(token, TAC, fee, …, to = curve)` | None |
| Privacy | Curve trade **amounts are public**. The buyer is an unlinkable escrow clone (`ConfidentialRouter.sol:953-956`). Whoever proves sees the witness (`docs/BUILD-A-TACIT-DAPP.md:1345-1371`). | Trades are private from minute one, but reserves are public, so a lone swap's size shows in the reserve change (`docs/AMM.md:64-67`). |
| Security | Our code holds TAC before graduation, so solvency and reentrancy matter, and we must audit it. | Solvency comes from the AMM itself. Almost no custom code. |
| Fits brief? | Yes: curve, 80% graduation, 1% fee split. | **No:** no curve, no 80% graduation, and the fee can't reach a multisig Treasury (§4). The creator sets the opening price. |

Two security notes on (a):
- **Graduation griefing:** pool founding is permissionless, so before graduation an attacker can buy tokens on the curve,
  register them (if not already registered) and **found the TOKEN/TAC pool at a skewed price**. Graduation would then add at
  that ratio, with the excess refunded to `to` (`TacitPublicAmm.sol:128-135`). There are two mitigations, each with a cost:
  (i) our own ERC-20 refuses transfers *to the ConfidentialPool* until graduation. That is an immutable rule with no admin, lifted automatically,
  but it rules out the `CanonicalBridgedERC20` (no hooks) and blocks private re-wrapping before graduation. (ii) At graduation the contract
  first trades against a pre-founded pool to restore the curve's final price, then adds. Complex, and the griefer, as founder, keeps LP that
  profits from the correction. → Decision for Phase 2, plus question Q11.
- **Anti-snipe cap:** a per-wallet cap can't be enforced, because private buyers arrive from fresh, one-shot escrow addresses. We can enforce a
  **per-transaction** and **per-block** cap for the first 10 minutes. We can't enforce a per-person cap. (Hard limit 7.8.)

---

## 4. Relay and fees

**How does a third-party dapp submit relayed operations?**
`POST https://api.tacit.finance/confidential/submit` with `{ type, op, memos, mode? }`. You get back a `jobId`, then poll
`GET /confidential/status` (`docs/BUILD-A-TACIT-DAPP.md:1300-1310`, handler at `worker/src/index.js:30292`). Fee floors
come from `GET /confidential/quote` and are in the asset's in-system units (`docs/BUILD-A-TACIT-DAPP.md:1312`). The client is
`dapp/confidential-relay.js`, wrapped by `makeConfidentialPoolUx` (`docs/BUILD-A-TACIT-DAPP.md:108-135`). Other paths:
prove-only (`mode: 'prove'`), a sealed input sent to one prover worker, or your own prover account (`docs/BUILD-A-TACIT-DAPP.md:1304-1311`,
`:1354-1356`). Any account can call `settle`, and the fee goes to `msg.sender` (`SPEC.md:625`). The open board
lets any relayer send a proof (`docs/BUILD-A-TACIT-DAPP.md:1308`).

**Can TacForge take its 1% inside the proof? No.** A proof carries only fee legs paid to whoever calls `settle`, bound by the
kernel, the opening context or the spend signature (`SPEC.md:672-683`). There is no third-party protocol-fee field. If we ran
our own relayer we would earn *relayer* fees, but users choose relayers, so that can't be enforced. That leaves:
- **Before graduation:** the 1% is charged **in the curve contract**, in TAC, split between the Treasury and the creator. This is enforceable.
- **After graduation:** a pool can carry a protocol-fee switch that skims part of the LP fee to a recipient fixed in the pool
  id. It is paid **as a stealth note to a 33-byte secp256k1 pubkey** (`ConfidentialPool.sol:1322-1329`, `SPEC.md:548-550`, `:687-688`).
  That recipient is a single key, not a multisig. Also, `TacitPublicAmm` only reaches no-skim pools (`TacitPublicAmm.sol:261-263`),
  so `createPairAndAddLiquidityPublic` can't found one (`ConfidentialPool.sol:1487`), and `OP_WRAP_SWAP`/`OP_SWAP_BLIND`
  refuse skim pools (`SPEC.md:667`, `:710`). The brief specifies the fee on the curve only, so we propose **no post-graduation
  TacForge fee**. The pool's own LP fee accrues to the locked liquidity.

**What users pay:** the relay fee is bound inside the proof and taken from the note, so no ETH is needed. The UI shows it from
`/confidential/quote` before signing, and asks again if it changes (`docs/EVM-POOL.md:276-280` is the same rule, applied to the EVM pool).

---

## 5. TAC

- **ERC-20:** `0xA1313eb9f3A445606D9583bcAc3ebeB56a858279`. Identify it by address, `MINTER()` = ConfidentialPool, or
  `ASSET_ID()` = `0xf0bbe868…3f94762b`. **Never by name**, since every canonical token is named "Tacit Token" (`docs/TAC.md:135-140`).
- **Pool asset id / scale:** `0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b`, `unitScale = 1e10`
  (`docs/BUILD-A-TACIT-DAPP.md:93`).
- **Wrap (ERC-20 → private note):** `pool.wrap(assetId, amount, commit)` escrows or burns, and records a pending deposit
  (`ConfidentialPool.sol:1270-1310`). An `OP_WRAP` proof then turns it into a note. These are two steps
  (`docs/BUILD-A-TACIT-DAPP.md:67-69`, `:182-229`). There are one-transaction variants (`proveWrap` plus the router's `wrapAndSettle*`,
  `docs/BUILD-A-TACIT-DAPP.md:210-213`). TAC is pool-minted, so wrapping **burns** the ERC-20 (`docs/TAC.md:143-146`).
- **Unwrap (note → ERC-20):** `OP_UNWRAP` / `OP_SEND_AND_UNWRAP`. The pool **mints** TAC to the recipient (`SPEC.md:642`, `:662`,
  `docs/TAC.md:143-146`).
- **Behaviour our contracts must handle:**
  - 18 decimals, but the pool only takes **whole multiples of 1e10 wei**. Any other amount reverts with `AmountNotAligned`
    (`docs/TAC.md:141-142`, `TacitPublicAmm.sol:255-259`). Every TAC amount our curve passes to `TacitPublicAmm` at
    graduation, or hands back through a re-wrap, must be 1e10-aligned. In-pool values must stay under 2⁶⁴ units.
  - **Permit2 holds a standing maximum allowance from every holder** (`docs/TAC.md:150-152`,
    `CanonicalBridgedERC20.sol:36-40`). Our TAC-holding contracts **must not implement EIP-1271** (`isValidSignature`). We
    read that otherwise a Permit2 signature "from" the contract could move its TAC. A test will pin this.
  - No transfer fee, rebasing, hooks, pause, blacklist or owner. Supports EIP-2612 permit (`docs/TAC.md:150-152`).
  - Supply can change only through the pool's mint and burn (`docs/TAC.md:143-149`), so `totalSupply` moves, but balances don't change by themselves.
- **wTAC** (`0x2018139a…`) is a 1:1 wrapper used only for farm rewards. We don't need it (`docs/TAC.md:153-155`).

---

## 6. Indexing

**Use Tacit's API for Tacit data. Run our own small indexer for TacForge data.**
- `worker/` is Tacit's hosted indexer and API (about 34k lines in `worker/src/index.js`, KV-backed). It reads Bitcoin and never holds funds
  (`README.md:245`). Useful routes:
  - `/assets/:id`: Bitcoin assets with `mint_authority`, for the "zero mint authority" check (`worker/src/index.js:32140`, `:15012-15024`).
  - `/assets/:id/openings` and `/disclosures`: for the supply-opening check (`:32178`, `:32327`).
  - `/confidential/index`: the pool's event stream (`:30308`).
  - `/confidential/quote`: relay fees.
  - `/reflection/status`.
  - `/amm/pools` reads the **Bitcoin-side** AMM registry (`:30935-30940`). Ethereum pool reserves come from `ConfidentialPool.pools(poolId)` over RPC (`docs/AMM.md:108-117`).
- Extending `worker/` would mean changing Tacit's production service. We don't need to. Launch data (curve trades,
  graduations, fees) comes from **our own contracts' events**, so a small indexer of our own (viem log reader into Postgres)
  is simpler and keeps us from depending on their deploys. The rug-check panel reads state on-chain directly.

---

## 7. Hard limits

These are things the immutable pool, or Tacit's current deployment, **cannot** do for us. None of them is worked around with an admin key.

1. **No custom logic in the pool.** The curve, graduation and anti-snipe rules must live in our own public Ethereum contracts (§3).
2. **No protocol fee inside a proof.** TacForge's fee can only be charged in our curve contract (§4).
3. **Fixed supply of a Bitcoin-issued token can't be checked on-chain.** Proven metadata has no supply field (§1). For Bitcoin
   launches, "21M, zero mint authority" is enforced by our UI and indexer refusing to list anything else, not by a contract. For
   Ethereum-etched launches it *is* enforced on-chain, by our minter contract.
4. **Retirement freezes graduated markets.** `applyPublicAddLiquidity` and `applyPublicSwap` carry `notRetired`
   (`ConfidentialPool.sol:1482`, `:1552`). Once the ops multisig (the lineage steward) calls `createNextGen`, which it can do once
   (`ConfidentialPool.sol:1129`, `SPEC.md:891-915`), swaps and adds stop in this pool. Only exits stay open. Liquidity we have
   locked "forever" would then sit in a pool that can't trade, and a curve that hasn't graduated yet could never graduate.
   We can't migrate it without an admin key, which we refuse. **This is the biggest dependency on Tacit's governance.** → Q7.
5. **Bitcoin-issued launches are slow and need special broadcast.** They need a non-standard transaction (MARA Slipstream),
   reflection depth plus proving time (hours), and Tacit's prover being live (§1).
6. **No supported testnet for the confidential pool, as far as the repo shows.** `docs/DEPLOYMENTS.md:318-320` says Sepolia has
   "no V1 pool". `contracts/deployments/11155111.json` lists a Sepolia `ConfidentialPool` at `0x000000003eD1…`, while the dapp's
   `signet` config names a different one, `0x991726A5…` (`dapp/confidential-deployments.js:134-153`). Its `relayBase` is the
   mainnet API, and `worker-relay/src` has no Sepolia references. Phase 3 can deploy *our* contracts to Sepolia, but we don't
   know of a live relay, prover or reflection there. → Q8.
7. **The fork test can't prove a confidential swap by itself.** A private swap needs a real SP1 proof built against the fork's
   exact roots and reserves (`docs/AMM.md:60-63`). That means the Succinct prover network (an account and per-proof cost), or a
   harness from Tacit. Public swaps, graduation and `exitAndExecute` recipes run on a fork with no proof except the exit's. → Q9.
8. **Per-wallet anti-snipe can't be enforced** against private buyers (§3). Per-transaction and per-block caps can.
9. **Privacy has limits we must state in the UI:** curve trade amounts are public; AMM reserves are public; a lone swap's size shows
   in the reserve change; the relay sees the witness of what it proves (`docs/BUILD-A-TACIT-DAPP.md:1366-1371`); relayed settles
   can be front-run (`audit/AUDITS.md:44`).
10. **Canonical-token branding.** Every Tacit canonical ERC-20 is named "Tacit Token" (§1). → Q2.
11. **Audit provenance.** Every review listed in `audit/AUDITS.md:3-32` was performed by AI models or AI-driven tooling. No
    engagement with a human audit firm is listed. That is relevant to our risk notice, since our contracts depend on theirs.

---

## 8. Candidate architectures

All three use the same graduation (`createPairAndAddLiquidityPublic` with LP held forever by our contract), the same private access
(`exitAndExecute`), and the same guarantees list. They differ in **how the token is issued** and **whether there is a curve**.

### A. Ethereum-etched token, public curve, confidential AMM after graduation

1. `LaunchFactory` (immutable, no owner) calls `CanonicalAssetFactory.etchCanonical(…, minter = LaunchFactory, …)`. It mints
   21,000,000 × 1e18 once, straight into that launch's `Curve`, and has no other mint or burn path. It then calls
   `ConfidentialPool.registerWrappedAuto(token, 0)`, which registers the token as an escrow asset with scale 1e10.
   - Alternative: our own Solady ERC-20 with a real name, if Tacit prefers that to "Tacit Token" (Q1/Q2). That variant also makes
     mitigation (i) for graduation griefing possible.
2. `Curve`: buys and sells priced in TAC, a 1% fee (half to the Treasury, half to the creator), an anti-snipe cap for the first 10 minutes,
   and a solvency invariant (the TAC held covers selling back every token sold).
3. At 80% sold, anyone may call `graduate()`, which runs once and atomically: the remaining tokens and the TAC raised go to
   `TacitPublicAmm.createPairAndAddLiquidityPublic`, with LP credited to the curve, which has no remove path.
4. Private trading before graduation: TAC note → `exitAndExecute` recipe → `Curve.buy` → `WrapTokenTipForwarder` → token note.
   After graduation: `route()` in the confidential AMM (`docs/BUILD-A-TACIT-DAPP.md:707-719`).

- **Pros:** live in minutes; every guarantee is enforced on-chain and testable on a fork; reuses Tacit's factory, registry, AMM,
  router and relay; matches Tacit's own (dormant) Factory tab.
- **Cons:** not Bitcoin-born. **This deviates from "Tacit's own fair-launch issuance"; flagged.** We also can't yet say whether
  an escrow-registered asset can cross out to Bitcoin (Q4). Curve amounts are public.

### B. Bitcoin-born token (`T_CETCH`, zero mint authority, published opening), same curve

1. The creator etches on Bitcoin, the way TAC was issued, using Tacit's Etch flow.
2. The asset is onboarded with a burn-deposit (MARA Slipstream). Reflection then registers its canonical ERC-20 → bridge mint → unwrap
   21M to the launch's `Curve`.
3. `Curve` opens only once it holds exactly 21,000,000 × 1e18 of `pool.canonicalTokenFor(assetId)`, and only if our indexer has
   checked the published opening and the zero mint authority. The rest is the same as A.

- **Pros:** truest to the brief: issued exactly like TAC; the supply opening is auditable on Bitcoin; the token can go back to Bitcoin.
- **Cons:** hours per launch; needs BTC and a non-standard broadcast; depends on reflection being live; the supply check is off-chain
  (hard limit 7.3); not testable end to end on any testnet we know of.

### C. No curve: seed the confidential AMM at birth

21M tokens plus the creator's TAC seed found the pool in one transaction, with LP locked at birth. It is private from block one and has the least
custom code. It **breaks the brief's rules** (no curve, no 80% graduation, no multisig fee path, creator-chosen price) and has the
worst sniping exposure. Listed for completeness. Not recommended.

### Recommendation

**Build the curve and graduation to work with either issuance path, and ship A first, with B as a second launch type.**
- `Curve` doesn't care how its token was issued. It only requires that it holds the token's entire 21M supply, which
  makes "no presale, no team allocation" a single check that both A and B share.
- A gives a working, fully on-chain-verifiable product we can fork-test now.
- Once the Tacit team confirms the burn-deposit and metadata path for third-party assets (Q3), and the Slipstream situation, B
  adds "Bitcoin-born" launches with no change to the curve. B is the "feels like Tacit" story. A is what we can make safe soonest.
- Graduation griefing (§3) must be decided before Phase 2 starts. My recommendation is mitigation (i), which means **our own
  ERC-20 for A**, unless Tacit wants the canonical-factory token for ecosystem reasons.

---

## 9. Where Tacit-native mechanics replace the TacForge spec

These are flagged so the TacForge spec can be updated (once we have it):

| TacForge spec assumes | Replaced by | Section |
|---|---|---|
| Plain ERC-20 issuance | `etchCanonical` canonical asset (A) or `T_CETCH` on Bitcoin (B) | §1, §8 |
| Uniswap pool at graduation | Tacit confidential AMM, founded through `TacitPublicAmm` | §2 |
| Burn LP tokens | LP shares held forever by an immutable contract with no remove path | §2 |
| Fees charged anywhere | Pre-graduation only, inside the curve; no TacForge fee after graduation | §4 |
| Users pay gas | Traders don't: relayed `exitAndExecute` and `route`, fee taken from the note. Creators do. | §4, §0 |
| Per-wallet anti-snipe | Per-transaction and per-block cap | §3, §7.8 |

---

## Questions for the Tacit team

1. Is `etchCanonical` on the mainnet `CanonicalAssetFactory` (`0x0000000042c2…`) a supported path for third parties, with
   minter = our immutable contract? Why is the dapp's Factory tab off on mainnet (`assetFactory: null`)?
2. Every canonical token is named "Tacit Token". Is that acceptable for community launches, or should TacForge use its own ERC-20
   so launches can't be mistaken for official Tacit assets?
3. For a new third-party `T_CETCH` asset, is the **burn-deposit** the only path that registers its canonical ERC-20
   (`reflect.rs:786-807`)? Is MARA Slipstream still required? What latency should we plan for end to end? Could
   `T_CXFER_BOUND` onboard a new asset instead?
4. Can a note of an **escrow-registered** ERC-20 (`registerWrappedAuto`) ever cross out to Bitcoin, or is that Bitcoin-homed assets only?
5. Does the hosted relay accept `exit` recipes that call **arbitrary third-party contracts** (our curve), or only an allowlist?
   What fee does it charge in TAC for an `exit` plus a later `OP_WRAP` settle, and will free budgets apply?
6. Is a recipe of `curve.buy` → `WrapTokenTipForwarder.wrapWithTip` (re-wrap in the same exit) a pattern you support? Any gotchas
   with deterministic output amounts for the commit?
7. **Lineage:** is there a plan or timeline for `createNextGen`? Would you commit to public notice beforehand? Is there any trustless way
   for liquidity locked in a retired pool to keep trading, or to move?
8. **Testnet:** which Sepolia `ConfidentialPool` is current (`0x000000003eD1…` in `11155111.json` or `0x991726A5…` in the dapp
   config)? Does any relay, prover or reflection serve it? If not, how do you want integrators to test: mainnet fork only?
9. Is there a harness for producing a real `OP_SWAP_ROUTE` proof against a **mainnet-fork** state (same chain id and pool
   address, so `CHAIN_BINDING` matches)? Or a recommended way to cover "a confidential AMM swap" in CI?
10. Could a protocol-fee pool's recipient be controlled by a multisig in practice? Is public-AMM support for skim pools planned?
11. Is there a recommended defence against pre-founding a graduation pool at a skewed price?
12. May TacForge call `api.tacit.finance` (`/assets`, `/confidential/quote`, `/confidential/index`) from a public app at
    launch-board volume? Any rate limits or a preferred self-host?
13. Which fee tier would you like graduated TOKEN/TAC pools to use (farms use 30 bps)?
14. Can you confirm that Permit2's standing TAC allowance can't move a contract's balance unless that contract implements EIP-1271?

## Open questions for the owner

1. Please add the TacForge spec at `docs/SPEC.md`. It isn't in the workspace yet.
2. Do you agree with retargeting the fork test from `evm-pool.json` to `ConfidentialPool`, `TacitPublicAmm` and `ConfidentialRouter` (§0)?
3. Do you approve recommendation A first, then B? And for graduation griefing: our own ERC-20 with a "no pool deposit until
   graduation" rule (i), or the price-sync approach (ii)?
4. Can you accept the lineage risk (7.4) as a disclosed risk, given that the alternative is an admin key we won't add?
5. Is there a budget for Succinct prover-network proofs, for the confidential-swap fork test?
