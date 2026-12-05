import { isBotWallet, isTestLaunch, teamFor } from "@/lib/team";
import { describe, expect, it } from "vitest";
import { duration, tac } from "@/lib/format";
import { isLiveMainnet } from "@/lib/live";
import { sortRows, type BoardRow } from "@/lib/rows";
import { launchStatus, refundsAvailable } from "@/lib/status";

describe("LOCAL TEST DATA banner", () => {
  const live = { network: "mainnet", configuredChainId: 1, rpcChainId: 1, factory: "0x1" };
  it("is hidden only for mainnet config, an RPC that reports chain 1, and a factory", () => {
    expect(isLiveMainnet(live)).toBe(true);
    expect(isLiveMainnet({ ...live, network: "local" })).toBe(false);
    expect(isLiveMainnet({ ...live, rpcChainId: 31337 })).toBe(false); // a fork that claims mainnet in config
    expect(isLiveMainnet({ ...live, rpcChainId: null })).toBe(false);
    expect(isLiveMainnet({ ...live, configuredChainId: 31337 })).toBe(false);
    expect(isLiveMainnet({ ...live, factory: null })).toBe(false);
  });
});

describe("status", () => {
  const s = { graduated: false, refunding: false, deadline: 100n, now: 50n, poolRetired: false };
  it("derives one status", () => {
    expect(launchStatus(s)).toBe("minting");
    expect(launchStatus({ ...s, now: 101n })).toBe("deadline-passed");
    expect(launchStatus({ ...s, refunding: true })).toBe("refunding");
    expect(launchStatus({ ...s, poolRetired: true })).toBe("pool-retired");
    expect(launchStatus({ ...s, graduated: true, now: 999n })).toBe("graduated");
    expect(refundsAvailable("deadline-passed")).toBe(true);
    expect(refundsAvailable("minting")).toBe(false);
  });
});

describe("format", () => {
  it("formats TAC and durations", () => {
    expect(tac(8n * 10n ** 18n)).toBe("8");
    expect(tac(8_080_000_000_000_000_000n)).toBe("8.08");
    expect(tac(1_234_567n * 10n ** 18n)).toBe("1,234,567");
    expect(tac(-5n * 10n ** 18n)).toBe("−5");
    expect(duration(0)).toBe("ended");
    expect(duration(59)).toBe("1m");
    expect(duration(3 * 3600 + 120)).toBe("3h 2m");
    expect(duration(2 * 86400 + 5 * 3600)).toBe("2d 5h");
  });
});

describe("board sorting", () => {
  const row = (symbol: string, o: Partial<BoardRow>): BoardRow => ({ mint: symbol, name: symbol, symbol, status: "minting", minted: 0, priceWei: "1000000000000000000", ageSec: 0, leftSec: 0, rugState: "pending", rugText: "", test: false, ...o });
  const rows = [
    row("A", { minted: 10, priceWei: "5000000000000000000", leftSec: 500, ageSec: 3 }),
    row("B", { minted: 500, priceWei: "1250000000000000000", leftSec: 100, ageSec: 2 }),
    row("C", { status: "graduated", minted: 1050, leftSec: -5, ageSec: 9, rugState: "pass" }),
    row("D", { status: "refunding", minted: 37, leftSec: -9, ageSec: 99 }),
  ];
  const by = (k: any, d: "asc" | "desc") => sortRows(rows, k, d).map((r) => r.symbol).join("");
  it("sorts by every column", () => {
    expect(by("mints", "desc")).toBe("CBDA");
    expect(by("age", "asc")).toBe("BACD");
    expect(by("deadline", "asc")).toBe("BACD"); // minting first, soonest first
    expect(by("status", "asc")).toBe("ABCD");
    expect(by("ticker", "desc")).toBe("DCBA");
    expect(by("rug", "desc")[0]).toBe("C");
  });
});

describe("team-run addresses (site config)", () => {
  it("recognises the local test launch and bot wallet in any letter case, and nothing on an unknown chain", () => {
    const t = teamFor(31337);
    expect(t.testLaunches.length).toBeGreaterThan(0);
    expect(isTestLaunch(31337, t.testLaunches[0]!.toLowerCase())).toBe(true);
    expect(isBotWallet(31337, t.botWallets[0]!.toUpperCase().replace("0X", "0x"))).toBe(true);
    expect(isTestLaunch(31337, "0x0000000000000000000000000000000000000001")).toBe(false);
    expect(teamFor(999)).toEqual({ testLaunches: [], botWallets: [] });
  });
  it("lists no mainnet addresses until the real test launches and bot wallet exist", () => {
    expect(teamFor(1)).toEqual({ testLaunches: [], botWallets: [] });
  });
});
