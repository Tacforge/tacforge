import { describe, expect, it } from "vitest";
import { planSweep, type SweepInputs } from "../../src/sweep/sweep.js";

const E = 10n ** 18n;
const base: SweepInputs = {
  ethWei: E / 20n, tacWei: 40n * E, bufferWei: E / 20n, tacPerEth: 2_000n * E, unitScale: 10n ** 10n, swapMarginBps: 300, minSweepTac: E,
};

describe("surplus sweep plan", () => {
  it("sends all TAC to the Treasury when the gas buffer is full", () => {
    expect(planSweep(base)).toEqual({ ethShortWei: 0n, swapTac: 0n, sweepTac: 40n * E, uncovered: false });
  });
  it("swaps just enough TAC to refill the buffer, plus a margin, and sweeps the rest", () => {
    // 0.01 ETH short at 2,000 TAC/ETH = 20 TAC, plus 3% = 20.6 TAC.
    const p = planSweep({ ...base, ethWei: E / 25n });
    expect(p.ethShortWei).toBe(E / 100n);
    expect(p.swapTac).toBe((206n * E) / 10n);
    expect(p.sweepTac).toBe(40n * E - p.swapTac);
    expect(p.uncovered).toBe(false);
  });
  it("swaps amounts the pool accepts (multiples of the TAC unit scale)", () => {
    const p = planSweep({ ...base, ethWei: base.bufferWei - 123_456_789n });
    expect(p.swapTac % base.unitScale).toBe(0n);
    expect(p.swapTac).toBeGreaterThan(0n);
  });
  it("flags a week whose fees didn't cover gas, and sweeps nothing", () => {
    const p = planSweep({ ...base, ethWei: 0n, tacWei: 10n * E });
    expect(p.uncovered).toBe(true);
    expect(p.swapTac).toBe(10n * E);
    expect(p.sweepTac).toBe(0n);
  });
  it("skips a transfer too small to be worth its gas", () => {
    expect(planSweep({ ...base, tacWei: E / 2n }).sweepTac).toBe(0n);
  });
  it("never swaps or sweeps more TAC than the bot holds", () => {
    for (const ethWei of [0n, E / 100n, E / 20n]) for (const tacWei of [0n, 1n, 5n * E, 400n * E]) {
      const p = planSweep({ ...base, ethWei, tacWei });
      expect(p.swapTac + p.sweepTac).toBeLessThanOrEqual(tacWei);
    }
  });
});
