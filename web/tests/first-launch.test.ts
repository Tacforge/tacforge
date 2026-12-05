import { describe, expect, it } from "vitest";
import { firstLaunchState } from "../src/lib/first-launch";
import type { Launch } from "../src/lib/data";

const l = (name: string, symbol: string, createdAt: bigint, shortWindow = false) => ({ name, symbol, createdAt, shortWindow, mint: `0x${createdAt}` }) as unknown as Launch;

describe("first launch spot", () => {
  it("is planned in preview and before any launch", () => {
    expect(firstLaunchState([l("Forge", "FORGE", 1n)], true).kind).toBe("planned");
    expect(firstLaunchState([], false).kind).toBe("planned");
    expect(firstLaunchState([l("X", "X", 1n, true)], false).kind).toBe("planned");
  });
  it("links the factory's first launch when it is Forge / FORGE", () => {
    const s = firstLaunchState([l("Other", "OTH", 9n), l("Forge", "FORGE", 5n)], false);
    expect(s.kind).toBe("live");
  });
  it("hides rather than point at someone else's first launch", () => {
    expect(firstLaunchState([l("Forge", "FORGE", 9n), l("Other", "OTH", 5n)], false).kind).toBe("hidden");
    expect(firstLaunchState([l("forge", "FORGE", 1n)], false).kind).toBe("hidden");
  });
});
