import "server-only";
import { getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { MINT_FEE, MINT_PRICE, MINT_SIZE, MINTS } from "./economics";
import { ammOut, UNIT_SCALE } from "./quote";
import { rugCheck } from "./rugcheck";
import { launchStatus } from "./status";
import type { Launch, MintEvent, PricePoint } from "./data";

/**
 * PREVIEW=1 example launches. Not tokens, not on any chain: plain numbers, labelled "Example: preview data, not a real
 * token" wherever they appear. Every figure is computed by the same code the live site uses (the rug check, the status,
 * and the graduated pool's trades through the exact AMM formula in ./quote.ts), so the pages behave as they will.
 */
const E18 = 10n ** 18n;
const DAY = 86_400n;
const fake = (n: number): Address => getAddress(`0x${"0".repeat(36)}e${n.toString(16).padStart(3, "0")}`);
const id = (s: string): Hex => keccak256(toHex(`tacforge-preview:${s}`));
export const PREVIEW_FACTORY = fake(0);
const CREATOR = fake(1);
const POOL_FEE_BPS = 30;
const LP_SHARES = 5_250_000_000_000n - 1000n;
const COST = MINT_PRICE + MINT_FEE;

/** The graduated example's trades since graduation: [hours after graduation, "buy" TAC in | "sell" tokens in, amount]. */
const TRADES: [number, "buy" | "sell", bigint][] = [
  [1, "buy", 5n], [2, "buy", 2n], [4, "buy", 8n], [5, "sell", 150_000n], [7, "buy", 1n], [9, "buy", 12n], [12, "buy", 3n],
  [15, "sell", 400_000n], [18, "buy", 6n], [22, "buy", 4n], [26, "sell", 80_000n], [30, "buy", 10n], [35, "buy", 2n],
  [40, "sell", 250_000n], [44, "buy", 7n], [50, "buy", 3n], [55, "sell", 120_000n], [60, "buy", 9n], [64, "buy", 2n],
];

function graduatedPool(graduatedAt: bigint) {
  let tac = (MINT_PRICE * MINTS) / UNIT_SCALE; // value units, as the pool stores them
  let tok = 10_500_000n * E18 / UNIT_SCALE;
  const history: PricePoint[] = [{ t: Number(graduatedAt), tacPerMint: (tac * MINT_SIZE) / tok }];
  for (const [h, side, amt] of TRADES) {
    if (side === "buy") {
      const vIn = (amt * E18) / UNIT_SCALE;
      const out = ammOut(tac, tok, vIn, BigInt(POOL_FEE_BPS));
      tac += vIn; tok -= out;
    } else {
      const vIn = (amt * E18) / UNIT_SCALE;
      const out = ammOut(tok, tac, vIn, BigInt(POOL_FEE_BPS));
      tok += vIn; tac -= out;
    }
    history.push({ t: Number(graduatedAt) + h * 3600, tacPerMint: (tac * MINT_SIZE) / tok });
  }
  return { tacReserve: tac * UNIT_SCALE, tokenReserve: tok * UNIT_SCALE, history };
}

function launch(now: bigint, o: { n: number; name: string; symbol: string; minted: bigint; graduated: boolean; refunding: boolean; deadline: bigint; soldOutAt: bigint; escrowTac: bigint; pool: Launch["pool"] }): Launch {
  const mint = fake(16 + o.n * 2), token = fake(17 + o.n * 2);
  const lpShares = o.graduated ? LP_SHARES : 0n;
  return {
    mint, token, name: o.name, symbol: o.symbol, metadataURI: "", creator: CREATOR, price: MINT_PRICE, fee: MINT_FEE,
    minted: o.minted, graduated: o.graduated, refunding: o.refunding, deadline: o.deadline, createdAt: o.deadline - 7n * DAY,
    soldOutAt: o.soldOutAt,
    status: launchStatus({ graduated: o.graduated, refunding: o.refunding, deadline: o.deadline, now, poolRetired: false, soldOutAt: o.soldOutAt }),
    lpShares, pool: o.pool, escrowTac: o.escrowTac, tokenAssetId: id(`${o.symbol}:asset`), poolId: id(`${o.symbol}:pool`), test: false, example: true,
    rug: rugCheck({
      factoryKnows: true, mintFactory: PREVIEW_FACTORY, factory: PREVIEW_FACTORY, tokenMint: mint, mint, totalSupply: 21_000_000n * E18,
      unlocked: o.graduated, graduated: o.graduated, lpShares, poolTotalShares: o.pool?.totalShares ?? 0n, price: MINT_PRICE, fee: MINT_FEE, block: 0n,
    }),
  };
}

/** The three examples, timed relative to `now` so the countdown and ages look right: live, graduated, refunding. */
/** The last 10 example mints up to `last`, spaced a few minutes apart before `at`, to made-up recipients. */
function mints(last: number, at: bigint, seed: number): MintEvent[] {
  return Array.from({ length: 10 }, (_, i) => ({
    n: last - i, to: fake(0x100 + ((seed * 37 + i * 11) % 200)), t: Number(at) - i * (180 + ((i * 97 + seed * 13) % 420)), tx: null,
  }));
}

export function previewLaunches(now: bigint): { launches: Launch[]; history: Record<string, PricePoint[]>; mints: Record<string, MintEvent[]> } {
  const gradAt = now - 3n * DAY + 4n * 3600n;
  const g = graduatedPool(gradAt);
  const live = launch(now, { n: 0, name: "Example Moth", symbol: "EXMOTH", minted: 712n, graduated: false, refunding: false, deadline: now + 2n * DAY + 7n * 3600n, soldOutAt: 0n, escrowTac: 712n * COST, pool: null });
  const graduated = launch(now, {
    n: 1, name: "Example Kettle", symbol: "EXKTTL", minted: MINTS, graduated: true, refunding: false, deadline: gradAt + 2n * DAY, soldOutAt: gradAt, escrowTac: 0n,
    pool: { tacReserve: g.tacReserve, tokenReserve: g.tokenReserve, totalShares: LP_SHARES + 1000n, feeBps: POOL_FEE_BPS },
  });
  const refunding = launch(now, { n: 2, name: "Example Lantern", symbol: "EXLNTN", minted: 640n, graduated: false, refunding: true, deadline: now - 2n * DAY, soldOutAt: 0n, escrowTac: (640n - 212n) * COST, pool: null });
  return {
    launches: [live, graduated, refunding], history: { [graduated.mint]: g.history },
    mints: { [live.mint]: mints(712, now - 95n, 1), [graduated.mint]: mints(1050, gradAt, 2), [refunding.mint]: mints(640, now - 2n * DAY - 4n * 3600n, 3) },
  };
}
