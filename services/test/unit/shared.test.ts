import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/shared/config.js";
import { _scrubForTest } from "../../src/shared/log.js";
import { feeInTac } from "../../src/shared/pricing.js";
import { RateLimiter, SerialQueue, QueueFullError } from "../../src/relayer/queue.js";

const base = { RPC_URL: "http://127.0.0.1:8545", CHAIN_ID: "1", FACTORY_ADDRESS: "0x000000000000000000000000000000000000dEaD" };
const FAKE_KEY = "0x" + "ab".repeat(32);

describe("config", () => {
  it("refuses the experimental gasless and private paths on mainnet, but allows them on a local chain", () => {
    for (const flag of ["EXPERIMENTAL_GASLESS", "EXPERIMENTAL_PRIVATE"]) {
      expect(() => loadConfig({ ...base, CHAIN_ID: "1", [flag]: "1" } as any)).toThrow(/disabled on mainnet/);
      expect(() => loadConfig({ ...base, CHAIN_ID: "31337", [flag]: "1" } as any)).not.toThrow();
    }
    expect(() => loadConfig({ ...base, CHAIN_ID: "1" } as any)).not.toThrow();
  });
  it("keeps experimental features off by default", () => {
    const c = loadConfig(base as any);
    expect(c.EXPERIMENTAL_GASLESS).toBe(false);
    expect(c.EXPERIMENTAL_PRIVATE).toBe(false);
  });
  it("never exposes the bot key in the config object", () => {
    const c = loadConfig({ ...base, BOT_PRIVATE_KEY: FAKE_KEY } as any);
    expect(JSON.stringify(c)).not.toContain("abab");
    expect(Object.keys(c)).not.toContain("BOT_PRIVATE_KEY");
    expect(c.botKey()).toBe(FAKE_KEY);
  });
  it("names bad variables without echoing their values", () => {
    expect(() => loadConfig({ ...base, BOT_PRIVATE_KEY: "0x1234secretish" } as any)).toThrow(/BOT_PRIVATE_KEY/);
    try {
      loadConfig({ ...base, BOT_PRIVATE_KEY: "0x1234secretish" } as any);
    } catch (e) {
      expect((e as Error).message).not.toContain("secretish");
    }
  });
});

describe("log scrubbing", () => {
  it("redacts 32-byte hex anywhere except under hash/id keys, and drops secret-named keys", () => {
    const out = _scrubForTest({ note: `oops ${FAKE_KEY}`, txHash: FAKE_KEY, poolId: FAKE_KEY, privateKey: "anything", nested: { apiKey: 1 } }) as any;
    expect(out.note).not.toContain("abab");
    expect(out.txHash).toBe(FAKE_KEY);
    expect(out.poolId).toBe(FAKE_KEY);
    expect(out.privateKey).toBe("[redacted]");
    expect(out.nested.apiKey).toBe("[redacted]");
  });
});

describe("feeInTac", () => {
  it("prices gas in TAC with the margin, rounding up", () => {
    // 100k gas at 1 gwei = 0.0001 ETH; 1,000 TAC per ETH -> 0.1 TAC; +20% -> 0.12 TAC
    expect(feeInTac(100_000n, 10n ** 9n, 1000n * 10n ** 18n, 2000)).toBe(12n * 10n ** 16n);
    expect(feeInTac(0n, 10n ** 9n, 10n ** 21n, 2000)).toBe(0n);
    expect(feeInTac(1n, 1n, 1n, 0)).toBe(1n); // never rounds a non-zero cost down to zero
  });
  it("matches the bounty sizing in SPEC §2.4: 2.625 TAC covers ~400k gas up to ~6.0 gwei", () => {
    const tacPerEth = 1094n * 10n ** 18n, bounty = 2625n * 10n ** 15n;
    expect(feeInTac(400_293n, 5_990_000_000n, tacPerEth, 0)).toBeLessThanOrEqual(bounty);
    expect(feeInTac(400_293n, 6_100_000_000n, tacPerEth, 0)).toBeGreaterThan(bounty);
  });
});

describe("SerialQueue", () => {
  it("runs jobs one at a time in order, even when one fails", async () => {
    const q = new SerialQueue(10);
    const order: number[] = [];
    let running = 0;
    const job = (i: number, fail = false) => async () => {
      running++;
      expect(running).toBe(1);
      await new Promise((r) => setTimeout(r, 5));
      order.push(i);
      running--;
      if (fail) throw new Error("x");
      return i;
    };
    const results = await Promise.allSettled([q.run(job(1)), q.run(job(2, true)), q.run(job(3))]);
    expect(order).toEqual([1, 2, 3]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(q.size).toBe(0);
  });
  it("refuses work beyond its depth", async () => {
    const q = new SerialQueue(1);
    const slow = q.run(() => new Promise((r) => setTimeout(r, 20)));
    await expect(q.run(async () => 1)).rejects.toBeInstanceOf(QueueFullError);
    await slow;
  });
});

describe("RateLimiter", () => {
  it("allows `limit` hits per window per key", () => {
    let t = 0;
    const rl = new RateLimiter(2, 1000, () => t);
    expect([rl.allow("a"), rl.allow("a"), rl.allow("a"), rl.allow("b")]).toEqual([true, true, false, true]);
    t = 1000;
    expect(rl.allow("a")).toBe(true);
  });
});
