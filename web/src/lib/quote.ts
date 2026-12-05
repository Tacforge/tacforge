/**
 * Trade-panel maths. Pure and client-safe. Mirrors Tacit's public AMM exactly (TacitPublicAmm.sol):
 *   - amounts enter the pool as value units: amount / unitScale, and must be exact multiples (`_toValue`, AmountNotAligned);
 *   - vOut = reserveOut · vIn·(10000 − fee) / (reserveIn·10000 + vIn·(10000 − fee)), floored (`_ammOut`);
 *   - it reverts if vOut is 0 or reaches the whole reserve (InsufficientLiquidity);
 *   - the output paid is vOut · unitScale.
 * Both TAC and every TacForge token use unitScale 1e10 on Tacit (18 decimals, 8 decimals of value).
 */
export const UNIT_SCALE = 10n ** 10n;
export const BPS = 10_000n;
const PPM = 1_000_000n;

/** Slippage limits for the trade panel: default 2%, presets 1/2/5%, custom up to 20%. */
export const SLIPPAGE = { defaultBps: 200, presetsBps: [100, 200, 500], maxBps: 2000 } as const;
/** Price-impact warnings: amber above 5%, red (and a confirmation box) above 15%. */
export const IMPACT = { amberPpm: 50_000n, redPpm: 150_000n } as const;

export class QuoteError extends Error {}

/** Tacit's `_ammOut`, in value units. */
export function ammOut(reserveIn: bigint, reserveOut: bigint, vIn: bigint, feeBps: bigint): bigint {
  const vInG = vIn * (BPS - feeBps);
  const vOut = (reserveOut * vInG) / (reserveIn * BPS + vInG);
  if (vOut === 0n || vOut >= reserveOut) throw new QuoteError("The pool can't fill that amount.");
  return vOut;
}

/** Round an amount down to what Tacit's AMM can take (a multiple of unitScale). `dust` is what's left over. */
export function align(amount: bigint, unitScale = UNIT_SCALE): { amount: bigint; dust: bigint } {
  const dust = amount % unitScale;
  return { amount: amount - dust, dust };
}

export type Quote = {
  /** What will actually be sent: the input rounded down to the AMM's unit. */
  amountIn: bigint;
  /** Input below the AMM's unit that can't be traded (0 for every amount the panel's buttons produce from aligned balances). */
  dust: bigint;
  amountOut: bigint;
  minOut: bigint;
  /** Price impact excluding the pool fee: how far this trade moves the price. Parts per million. */
  impactPpm: bigint;
  /** Average price paid, as output per input, scaled by 1e18. */
  execPrice: bigint;
  /** Price before the trade, output per input, scaled by 1e18. */
  spotPrice: bigint;
  /** The pool fee taken from the input, in input units. */
  feePaid: bigint;
};

/**
 * An exact-in quote against a pool's reserves (in wei: value units × unitScale, as the site stores them).
 * Matches `TacitPublicAmm.quoteSwap` to the wei for the same reserves.
 */
export function quoteExactIn(q: { amountIn: bigint; reserveIn: bigint; reserveOut: bigint; feeBps: bigint | number; slippageBps: number; unitScale?: bigint }): Quote {
  const u = q.unitScale ?? UNIT_SCALE;
  const feeBps = BigInt(q.feeBps);
  if (q.slippageBps < 0 || q.slippageBps > SLIPPAGE.maxBps) throw new QuoteError(`Slippage must be between 0 and ${SLIPPAGE.maxBps / 100}%.`);
  const { amount, dust } = align(q.amountIn, u);
  if (amount === 0n) throw new QuoteError("Enter an amount.");
  const rIn = q.reserveIn / u, rOut = q.reserveOut / u, vIn = amount / u;
  const vOut = ammOut(rIn, rOut, vIn, feeBps);
  const amountOut = vOut * u;
  return {
    amountIn: amount, dust, amountOut,
    minOut: minOutFor(amountOut, q.slippageBps),
    impactPpm: (vIn * PPM) / (rIn + vIn),
    execPrice: (amountOut * 10n ** 18n) / amount,
    spotPrice: (q.reserveOut * 10n ** 18n) / q.reserveIn,
    feePaid: (amount * feeBps) / BPS,
  };
}

/** The minimum accepted output: the quote less the slippage tolerance, rounded down. */
export const minOutFor = (amountOut: bigint, slippageBps: number) => (amountOut * (BPS - BigInt(slippageBps))) / BPS;

export type ImpactLevel = "ok" | "amber" | "red";
export const impactLevel = (ppm: bigint): ImpactLevel => (ppm > IMPACT.redPpm ? "red" : ppm > IMPACT.amberPpm ? "amber" : "ok");

/** Sell buttons: 25/50/75% of the balance, and 100% = exactly the balance (no dust left when the balance is aligned). */
export function sellAmount(balance: bigint, pct: 25 | 50 | 75 | 100, unitScale = UNIT_SCALE): bigint {
  if (pct === 100) return align(balance, unitScale).amount;
  return align((balance * BigInt(pct)) / 100n, unitScale).amount;
}

/** Parse a custom slippage in percent ("0.5", "3", "20"): null if invalid or above the cap. */
export function parseSlippage(s: string): number | null {
  const t = s.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return null;
  const bps = Math.round(Number(t) * 100);
  return bps > 0 && bps <= SLIPPAGE.maxBps ? bps : null;
}

/** Percent with two decimals from parts per million. */
export const pctFromPpm = (ppm: bigint) => `${(Number(ppm) / 10_000).toFixed(2)}%`;
