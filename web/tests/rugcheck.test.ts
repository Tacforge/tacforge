import { describe, expect, it } from "vitest";
import { rugCheck, rugSummary } from "@/lib/rugcheck";

const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
const base = {
  factoryKnows: true, mintFactory: A(1), factory: A(1), tokenMint: A(2), mint: A(2),
  totalSupply: 21_000_000n * 10n ** 18n, unlocked: false, graduated: false, lpShares: 0n, poolTotalShares: 0n,
  price: 25n * 10n ** 16n, fee: 25n * 10n ** 14n, block: 100n,
};
const state = (r: ReturnType<typeof rugCheck>, k: string) => r.checks.find((c) => c.key === k)!.state;

describe("rug check", () => {
  it("passes a healthy minting launch: 4/4, with liquidity pending and not counted", () => {
    const r = rugCheck(base);
    expect(r.checks.map((c) => c.state)).toEqual(["pass", "pass", "pass", "pending", "pass"]);
    expect(rugSummary(r)).toEqual({ state: "pass", text: "4/4 pass · liquidity locks at graduation" });
    // A launch in refunds never graduates, so it doesn't promise a liquidity lock.
    expect(rugSummary(r, true)).toEqual({ state: "pass", text: "4/4 pass · refunds open" });
    expect(r.block).toBe(100n);
  });

  it("passes a graduated launch with its LP locked", () => {
    const r = rugCheck({ ...base, graduated: true, unlocked: true, lpShares: 5000n, poolTotalShares: 6000n });
    expect(rugSummary(r)).toEqual({ state: "pass", text: "5/5 pass" });
  });

  it("fails each check on the matching bad read", () => {
    expect(state(rugCheck({ ...base, factoryKnows: false }), "factory")).toBe("fail");
    expect(state(rugCheck({ ...base, tokenMint: A(9) }), "factory")).toBe("fail");
    expect(state(rugCheck({ ...base, totalSupply: 1n }), "supply")).toBe("fail");
    expect(state(rugCheck({ ...base, unlocked: true }), "lock")).toBe("fail");
    expect(state(rugCheck({ ...base, graduated: true, unlocked: true, lpShares: 5000n, poolTotalShares: 5500n }), "liquidity")).toBe("fail");
    expect(state(rugCheck({ ...base, price: 8n * 10n ** 18n, fee: 8n * 10n ** 16n }), "price")).toBe("fail");
    expect(state(rugCheck({ ...base, fee: 0n }), "price")).toBe("fail");
    expect(rugSummary(rugCheck({ ...base, factoryKnows: false }))).toEqual({ state: "fail", text: "3 failed · liquidity locks at graduation" });
  });
});
