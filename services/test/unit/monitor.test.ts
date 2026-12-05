import { describe, expect, it } from "vitest";
import { Alerter } from "../../src/monitor/alerts.js";
import { evaluate, MINTS, type LaunchState } from "../../src/monitor/checks.js";

const ZERO = "0x0000000000000000000000000000000000000000" as const;
const A = "0x00000000000000000000000000000000000000A1" as const;
const launch = (o: Partial<LaunchState> = {}): LaunchState => ({
  mint: A, token: A, minted: 100n, graduated: false, refunding: false, soldOutAt: 0n, deadline: 10_000_000n,
  escrowTac: 808n * 10n ** 18n, outstandingTokens: 2_000_000n * 10n ** 18n, owed: 808n * 10n ** 18n,
  lpShares: 0n, poolTotalShares: 0n, creator: A, createdAt: 0n, ...o,
});
const run = (o: Partial<Parameters<typeof evaluate>[0]> = {}) =>
  evaluate({ nowSeconds: 1_000_000n, launches: [launch()], poolSuccessor: ZERO, gasPriceWei: 10n ** 8n, bots: [], minBotWei: 10n ** 16n, ...o });
const keys = (o: Partial<Parameters<typeof evaluate>[0]> = {}) => run(o).map((a) => `${a.severity}:${a.key.split(":")[0]}`);

describe("monitor rules", () => {
  it("is quiet for a healthy launch, apart from announcing it once", () => expect(keys()).toEqual(["info:launch-created"]));
  it("pages on Tacit pool retirement", () => expect(keys({ poolSuccessor: A })).toContain("critical:tacit-pool-retired"));
  it("pages when the escrow can't cover refunds (G4)", () =>
    expect(keys({ launches: [launch({ escrowTac: 1n })] })).toContain("critical:escrow-short"));
  it("pages on more than 1,050 mints (G4)", () =>
    expect(keys({ launches: [launch({ minted: MINTS + 1n })] })).toContain("critical:overmint"));
  it("pages when locked LP shares are missing (G6)", () => {
    expect(keys({ launches: [launch({ graduated: true, lpShares: 5000n, poolTotalShares: 5999n })] })).toContain("critical:lp-missing");
    expect(keys({ launches: [launch({ graduated: true, lpShares: 5000n, poolTotalShares: 9000n })] })).not.toContain("critical:lp-missing");
  });
  it("reports graduation, failure and deadlines", () => {
    expect(keys({ launches: [launch({ graduated: true, lpShares: 1n, poolTotalShares: 1001n })] })).toContain("info:graduated");
    expect(keys({ launches: [launch({ refunding: true })] })).toContain("warning:refunding");
    expect(keys({ launches: [launch({ deadline: 999_000n })] })).toContain("warning:deadline-passed");
    expect(keys({ launches: [launch({ deadline: 1_050_000n })] })).toContain("info:deadline-24h");
  });
  it("warns when the graduation bounty is below gas cost near graduation", () => {
    expect(keys({ launches: [launch({ minted: 1047n })], gasPriceWei: 7n * 10n ** 9n })).toContain("info:bounty-short");
    expect(keys({ launches: [launch({ minted: 1047n })], gasPriceWei: 5n * 10n ** 9n })).not.toContain("info:bounty-short");
    expect(keys({ launches: [launch({ minted: 100n })], gasPriceWei: 7n * 10n ** 9n })).not.toContain("info:bounty-short");
  });
  it("alerts on GraduationPending (G16), and not once refunds are open or it graduated", () => {
    expect(keys({ launches: [launch({ minted: MINTS, soldOutAt: 999_000n })] })).toContain("warning:graduation-pending");
    expect(keys({ launches: [launch({ minted: MINTS, soldOutAt: 999_000n })] })).not.toContain("warning:deadline-passed");
    expect(keys({ launches: [launch({ minted: MINTS, soldOutAt: 999_000n, refunding: true })] })).not.toContain("warning:graduation-pending");
    expect(keys({ launches: [launch({ minted: MINTS, soldOutAt: 999_000n, graduated: true, lpShares: 1n, poolTotalShares: 1001n })] })).not.toContain("warning:graduation-pending");
  });
  it("warns when a bot wallet runs low", () =>
    expect(keys({ bots: [{ name: "relayer", address: A, balanceWei: 1n }] })).toContain("warning:bot-low"));
});

describe("launch-slot watch (I-5)", () => {
  const C = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
  const many = (n: number, f: (i: number) => Partial<LaunchState>) => Array.from({ length: n }, (_, i) => launch({ mint: C(1000 + i), ...f(i) }));
  it("announces every launch with its slot number", () => {
    const a = run({ launches: many(2, (i) => ({ creator: C(i), createdAt: BigInt(i) * 86_400n })) }).filter((x) => x.key.startsWith("launch-created"));
    expect(a.map((x) => x.title)).toEqual(["New launch (1 of 25)", "New launch (2 of 25)"]);
  });
  it("warns at 5 slots left and when the cap is full", () => {
    expect(keys({ launches: many(19, (i) => ({ creator: C(i), createdAt: BigInt(i) * 86_400n })) })).not.toContain("warning:slots-low");
    expect(keys({ launches: many(20, (i) => ({ creator: C(i), createdAt: BigInt(i) * 86_400n })) })).toContain("warning:slots-low");
    expect(keys({ launches: many(25, (i) => ({ creator: C(i), createdAt: BigInt(i) * 86_400n })) })).toContain("warning:slots-full");
  });
  it("flags one creator with 3 or more launches", () => {
    expect(keys({ launches: many(3, (i) => ({ creator: C(i % 2), createdAt: BigInt(i) * 86_400n })) })).not.toContain("warning:squat-creator");
    expect(keys({ launches: many(3, (i) => ({ creator: C(7), createdAt: BigInt(i) * 86_400n })) })).toContain("warning:squat-creator");
  });
  it("flags 3 launches within an hour, but not spread out", () => {
    expect(keys({ launches: many(3, (i) => ({ creator: C(i), createdAt: 5000n + BigInt(i) * 1000n })) })).toContain("warning:squat-burst");
    expect(keys({ launches: many(3, (i) => ({ creator: C(i), createdAt: BigInt(i) * 3601n })) })).not.toContain("warning:squat-burst");
  });
});

describe("surplus sweep watch", () => {
  const E = 10n ** 18n;
  const sweep = { maxBotWei: E / 10n, minSweepTac: E };
  const bot = (o: object) => ({ name: "relayer", address: A, balanceWei: E / 20n, ...o });
  it("is quiet when the bot swept within 8 days", () =>
    expect(keys({ sweep, bots: [bot({ tacWei: 50n * E, lastSweepAt: 1_000_000n - 7n * 86_400n })] })).not.toContain("warning:sweep-overdue"));
  it("warns when fees haven't been swept for over 8 days", () =>
    expect(keys({ sweep, bots: [bot({ tacWei: 50n * E, lastSweepAt: 1_000_000n - 9n * 86_400n })] })).toContain("warning:sweep-overdue"));
  it("doesn't nag about dust below the sweep minimum", () =>
    expect(keys({ sweep, bots: [bot({ tacWei: E / 2n })] })).not.toContain("warning:sweep-overdue"));
  it("warns when the bot holds more ETH than its buffer cap", () =>
    expect(keys({ sweep, bots: [bot({ balanceWei: E })] })).toContain("warning:bot-eth-high"));
});

describe("Alerter", () => {
  it("dedupes within the cooldown, repeats critical every 10 minutes, and re-fires after clear", async () => {
    let t = 0;
    const posted: string[] = [];
    const al = new Alerter("https://hooks.example/x", 3_600_000, () => t, async (_u, b) => posted.push(b));
    const warn = { key: "w", severity: "warning" as const, title: "W", detail: "d" };
    const crit = { key: "c", severity: "critical" as const, title: "C", detail: "d" };
    expect(await al.send(warn)).toBe(true);
    expect(await al.send(warn)).toBe(false);
    expect(await al.send(crit)).toBe(true);
    t = 11 * 60 * 1000;
    expect(await al.send(crit)).toBe(true);
    expect(await al.send(warn)).toBe(false);
    al.clear("w");
    expect(await al.send(warn)).toBe(true);
    expect(posted).toHaveLength(4);
    expect(JSON.parse(posted[0]!).content).toContain("**W**");
  });
  it("survives a failing webhook", async () => {
    const al = new Alerter("https://hooks.example/x", 1, Date.now, async () => { throw new Error("down"); });
    expect(await al.send({ key: "k", severity: "info", title: "t", detail: "d" })).toBe(true);
  });
});
