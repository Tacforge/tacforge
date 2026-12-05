# Ideas deferred to v1 (after the human audit)

Nothing here is in v0. Each item needs the human audit first, and some need answers from the Tacit team (`docs/QUESTIONS-FOR-TACIT.md`).

## 1. Pool-retirement liquidity fallback

**The problem.** Tacit's pool can be retired once by its steward (`ConfidentialPool.successor()`, `ConfidentialPool.sol:553`,
set by `createNextGen`, `:1125-1150`). After retirement, adds and swaps stop (`:1482`, `:1552`), but removals stay open
(`applyPublicRemoveLiquidity` has no `notRetired`, `:1510-1517`; `docs/DEPLOYMENTS.md:352-357`). A graduated v0 token's
locked liquidity would stay in a pool that can no longer trade.

**v0 behaviour.**
- If retirement happens *before* graduation, refunds open (G13).
- If it happens *after* graduation, the liquidity is frozen. This is a disclosed risk.

**v1 proposal.**
- A permissionless `retire()` that anyone may call, once, only when `ConfidentialPool.successor() != 0`.
- It removes the mint contract's LP shares from the retired pool into the mint contract, and opens a constant-product
  market inside the mint contract with the same 30 bps fee and the same reserves.
- That market has no LP withdrawal function, so the liquidity stays locked forever and keeps trading, publicly.
- The pool's own locked `MINIMUM_LIQUIDITY` (1,000 shares) stays behind.

**Why not migrate to the successor pool instead.**
- Its code is the steward's choice, and its public AMM can't be discovered on chain (`PUBLIC_AMM` is `internal`, `:255`).
- Each generation mints its own TAC (`docs/TAC.md:156-158`).
- Pushing locked liquidity into unseen code would hand control of it to the steward.

Revisit if Tacit answers questions Q1–Q3.

## 2. Other v1 items

- Remove the 25-launch cap, and re-set the price bounds.
