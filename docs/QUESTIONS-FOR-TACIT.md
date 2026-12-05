# Questions for the Tacit team

From TacForge (community project, "built on Tacit", not official Tacit). Our reading of your repo at commit `f8af997f` is cited
as `path:line`. Please correct anything we've misread.

Sorted by what each answer blocks. **Phase 2** is our contracts plus mainnet-fork tests. **Phase 3** is a capped mainnet beta.

---

## A. Affects our Phase 2 contract design (we're proceeding on the stated assumption)

1. **Successor pool interface.** `successor()` is on chain (`ConfidentialPool.sol:553`), but the successor's code is the steward's
   choice, and `PUBLIC_AMM` is `internal` (`:255`). Will a successor expose a discoverable public AMM, and accept liquidity from
   locked positions in the old pool? *Assumption:* none, so we build a permissionless fallback market triggered by `successor() != 0`.
2. **TAC across generations.** `docs/TAC.md:156-158` says a later pool mints its own canonical tokens. Will the successor accept the
   current TAC ERC-20 (for example as an escrow asset, or by a 1:1 path), so locked TOKEN/TAC liquidity could move atomically?
   *Assumption:* no.
3. **Lineage plans.** Is there a timeline for `createNextGen`, and would you commit to public notice before it?
4. **Exit recipes calling third-party contracts.** The worker checks only a recipe's shape (`worker/src/confidential-settle.js:69-100`).
   Is a TAC `unwrap` to a recipe escrow whose calls target *our* contracts acceptable to the hosted relay as policy? *Assumption:* yes.
5. **Activating TAC exits.** `exit-activate.js:81-84` activates ETH exits only. Would you consider activating TAC exits, with the
   fee valued in TAC? *Assumption:* no. We ship our own permissionless activator that is paid a TAC tip from the recipe.
6. **Permit2 and contracts.** Please confirm that Permit2's standing TAC allowance (`docs/TAC.md:150-152`) can't move TAC held by a
   contract that doesn't implement EIP-1271. *Assumption:* it can't. We forbid 1271 in our contracts.

## B. Blocks the Phase 3 beta (gasless and private flows in production)

7. **Gasless launch by private TAC.** Can a relayed `unwrap` of a TAC note pay its relay fee in TAC (cTAC) at a priced floor? Or does
   it fall under unpriced or free-budget rules? `/confidential/quote` omits wrap tips for cTAC (`docs/BUILD-A-TACIT-DAPP.md:1312`).
8. **Relay fees for new tokens.** After graduation, a private sell of TOKEN pays its relay fee in TOKEN, the input asset
   (`docs/BUILD-A-TACIT-DAPP.md:713`). TOKEN pairs only with TAC, not cETH/USD/cBTC (`docs/BUILD-A-TACIT-DAPP.md:366-368`). Will such
   fees be refused, relayed as unpriced work, or valued through TAC?
9. **Re-wrap settles.** A deposit created by a recipe (through `WrapTokenTipForwarder`) needs an `OP_WRAP` settle. With no ETH tip
   available inside an escrow, does that rely on the free daily budget? Can the tip be paid in TAC instead?
10. **API use.** May a public app call `api.tacit.finance` (`/confidential/quote`, `/confidential/index`, `/confidential/submit`)
    at launch-board volume? Any rate limits, or a preferred self-hosted relay (`docs/RUN-A-RELAY.md`)?
11. **Fee tier.** Do you have a preferred fee tier for graduated TOKEN/TAC pools? We plan 30 bps, the tier your farm pools use (`docs/FARMS.md:41`).

## C. Blocks later testing (not Phase 2)

12. **Private swap test setup.** Is there a harness for producing real `OP_SWAP_ROUTE` / `unwrap` proofs against a **mainnet fork**
    (same chain id and pool address, so `CHAIN_BINDING` matches)? Or a mock-verifier pattern from `readiness-gate.sh` that integrators
    can reuse? We have no Succinct budget yet.
13. **Testnet.** Is there any testnet deployment of `ConfidentialPool` + `TacitPublicAmm` + `ConfidentialRouter`, with a relay and
    prover? The Sepolia mirror in `docs/DEPLOYMENTS.md:318-323` is the ETH-only `TacitEvmPool`, which has no AMM.
    `contracts/deployments/11155111.json` lists a pool at `0x000000003eD1…`, and `dapp/confidential-deployments.js:136` names
    `0x991726A5…` for signet. Which, if either, is live and served?

## D. Not blocking (good to know)

14. Could a protocol-fee pool's recipient (a 33-byte pubkey, `ConfidentialPool.sol:1322-1329`) be controlled by a multisig in
    practice? Is public-AMM support for fee-skim pools planned?
15. Is there a recommended defence for Bitcoin-born tokens (no transfer hook) against someone founding the graduation pool early at a skewed price?
16. Is `etchCanonical` on the mainnet `CanonicalAssetFactory` intended for third parties? The dapp's Factory tab is off on mainnet.
    (We now use our own ERC-20, so this is only for completeness.)
17. Can a note of an escrow-registered ERC-20 ever cross out to Bitcoin?
