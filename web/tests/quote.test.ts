import { describe, expect, it } from "vitest";
import { align, ammOut, impactLevel, minOutFor, parseSlippage, QuoteError, quoteExactIn, sellAmount, SLIPPAGE, UNIT_SCALE } from "@/lib/quote";

const E18 = 10n ** 18n;
// A pool as it opens at graduation: 262.5 TAC against 10,500,000 tokens (in wei).
const TAC_R = 2625n * E18 / 10n, TOK_R = 10_500_000n * E18;

describe("constant-product quote (Tacit's _ammOut)", () => {
  it("matches the Solidity formula by hand: 1 TAC into the opening pool at 30 bps", () => {
    const vIn = E18 / UNIT_SCALE; // 1e8
    const rIn = TAC_R / UNIT_SCALE, rOut = TOK_R / UNIT_SCALE;
    const vInG = vIn * 9970n;
    expect(ammOut(rIn, rOut, vIn, 30n)).toBe((rOut * vInG) / (rIn * 10_000n + vInG));
    const q = quoteExactIn({ amountIn: E18, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 });
    expect(q.amountOut).toBe(ammOut(rIn, rOut, vIn, 30n) * UNIT_SCALE);
    // ≈ 39,697 tokens: 40,000 at the mint price, less the 0.3% fee and the price impact
    expect(q.amountOut / E18).toBe(39_729n);
    expect(q.amountOut % UNIT_SCALE).toBe(0n);
  });
  it("rounds down, like the pool, so the quote never promises more than the chain pays", () => {
    for (const amt of [1n, 7n, 12_345n, 999_999n]) {
      const vIn = amt * 10n ** 6n;
      const exact = (Number(TOK_R / UNIT_SCALE) * Number(vIn) * 0.997) / (Number(TAC_R / UNIT_SCALE) + Number(vIn) * 0.997);
      expect(Number(ammOut(TAC_R / UNIT_SCALE, TOK_R / UNIT_SCALE, vIn, 30n))).toBeLessThanOrEqual(exact);
    }
  });
  it("refuses amounts the pool can't fill, as Tacit does (InsufficientLiquidity)", () => {
    expect(() => ammOut(1000n, 10n, 1n, 30n)).toThrow(QuoteError); // vOut rounds to 0
    expect(() => quoteExactIn({ amountIn: 0n, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 })).toThrow(QuoteError);
  });
  it("only sends amounts aligned to the AMM's unit, reporting the rest as dust", () => {
    const q = quoteExactIn({ amountIn: E18 + 123n, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 });
    expect(q.amountIn).toBe(E18);
    expect(q.dust).toBe(123n);
    expect(align(5n * UNIT_SCALE + 9n)).toEqual({ amount: 5n * UNIT_SCALE, dust: 9n });
  });
  it("reports price impact excluding the fee: vIn / (reserveIn + vIn)", () => {
    const q = quoteExactIn({ amountIn: TAC_R, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 });
    expect(q.impactPpm).toBe(500_000n); // doubling the TAC side moves the price 50%
    const small = quoteExactIn({ amountIn: E18 / 10n, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 });
    expect(small.impactPpm).toBe(380n); // 0.038%
    expect(small.feePaid).toBe(E18 / 10n * 30n / 10_000n);
  });
  it("prices a sell symmetrically: token in, TAC out", () => {
    const q = quoteExactIn({ amountIn: 40_000n * E18, reserveIn: TOK_R, reserveOut: TAC_R, feeBps: 30, slippageBps: 200 });
    expect(q.amountOut).toBeLessThan(E18); // 40,000 tokens sell for a bit under 1 TAC
    expect(q.amountOut).toBeGreaterThan((E18 * 99n) / 100n);
  });
});

describe("slippage and minimum out", () => {
  it("defaults to 2%, with 1/2/5% presets and a 20% cap", () => {
    expect(SLIPPAGE.defaultBps).toBe(200);
    expect(SLIPPAGE.presetsBps).toEqual([100, 200, 500]);
    expect(SLIPPAGE.maxBps).toBe(2000);
  });
  it("minOut = quote × (1 − slippage), rounded down", () => {
    expect(minOutFor(1000n, 200)).toBe(980n);
    expect(minOutFor(999n, 100)).toBe(989n); // 989.01 → 989
    const q = quoteExactIn({ amountIn: E18, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 500 });
    expect(q.minOut).toBe((q.amountOut * 9500n) / 10_000n);
  });
  it("parses custom slippage up to 20% and rejects anything else", () => {
    expect(parseSlippage("0.5")).toBe(50);
    expect(parseSlippage("3")).toBe(300);
    expect(parseSlippage("20")).toBe(2000);
    expect(parseSlippage("20.01")).toBeNull();
    expect(parseSlippage("25")).toBeNull();
    expect(parseSlippage("0")).toBeNull();
    expect(parseSlippage("-1")).toBeNull();
    expect(parseSlippage("abc")).toBeNull();
    expect(parseSlippage("1.234")).toBeNull();
  });
  it("refuses a slippage above the cap when quoting", () => {
    expect(() => quoteExactIn({ amountIn: E18, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 2001 })).toThrow(QuoteError);
  });
});

describe("impact warnings", () => {
  it("is amber above 5% and red above 15%", () => {
    expect(impactLevel(50_000n)).toBe("ok");
    expect(impactLevel(50_001n)).toBe("amber");
    expect(impactLevel(150_000n)).toBe("amber");
    expect(impactLevel(150_001n)).toBe("red");
  });
  it("a 50 TAC buy into the opening pool is red; 15 TAC amber; 1 TAC fine", () => {
    const lvl = (tac: bigint) => impactLevel(quoteExactIn({ amountIn: tac * E18, reserveIn: TAC_R, reserveOut: TOK_R, feeBps: 30, slippageBps: 200 }).impactPpm);
    expect(lvl(1n)).toBe("ok");
    expect(lvl(15n)).toBe("amber");
    expect(lvl(50n)).toBe("red");
  });
});

describe("percentage sell buttons", () => {
  const bal = 123_456n * E18 + 7n * UNIT_SCALE; // aligned, like every balance from minting or swapping
  it("100% sells exactly the balance, with no dust left", () => {
    expect(sellAmount(bal, 100)).toBe(bal);
    const q = quoteExactIn({ amountIn: sellAmount(bal, 100), reserveIn: TOK_R, reserveOut: TAC_R, feeBps: 30, slippageBps: 200 });
    expect(q.amountIn).toBe(bal);
    expect(q.dust).toBe(0n);
  });
  it("25/50/75% are aligned and never exceed the balance", () => {
    for (const p of [25, 50, 75] as const) {
      const a = sellAmount(bal, p);
      expect(a % UNIT_SCALE).toBe(0n);
      expect(a).toBeLessThanOrEqual((bal * BigInt(p)) / 100n);
      expect((bal * BigInt(p)) / 100n - a).toBeLessThan(UNIT_SCALE);
    }
  });
  it("an unaligned balance (only possible by receiving an odd transfer) leaves under 1e-8 token unsold", () => {
    const odd = bal + 5n;
    expect(odd - sellAmount(odd, 100)).toBe(5n);
  });
});
