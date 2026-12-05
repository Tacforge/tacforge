/**
 * The fixed launch economics (contracts/src/TacForgeMint.sol constants; docs/SPEC.md §2). Every launch is the same.
 * Shown on the create form and the docs; each launch's own values are still read from the chain and checked
 * against these by the rug check.
 */
const E = 10n ** 18n;
export const MINTS = 1050n;
export const MINT_SIZE = 10_000n * E; // tokens per mint
export const MINT_PRICE = 25n * 10n ** 16n; // 0.25 TAC
export const MINT_FEE = MINT_PRICE / 100n; // 0.0025 TAC
export const GRADUATION_BOUNTY = MINT_FEE * MINTS; // all mint fees, 2.625 TAC, to the sender of the 1,050th mint
export const MAX_RAISE = MINT_PRICE * MINTS; // 262.5 TAC
/** The mint price only: 262.5 TAC, paired with 10,500,000 tokens, so the pool opens at exactly the mint price. */
export const POOL_TAC_AT_GRADUATION = MINT_PRICE * MINTS;
export const POOL_TOKENS_AT_GRADUATION = 10_500_000n * E;
