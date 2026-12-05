import { decodeFunctionData, erc20Abi } from "viem";
import { describe, expect, it } from "vitest";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "@/lib/abis";
import { AMM, ammAbi, createTx, mintTx, refundTx, swapTx, TAC, TAC_ASSET_ID, withSlippage, approveCall } from "@/lib/tx";

const M = "0x00000000000000000000000000000000000000aa" as const;
const U = "0x00000000000000000000000000000000000000bb" as const;
const T = "0x00000000000000000000000000000000000000cc" as const;
const E = 10n ** 18n;

describe("transaction builders", () => {
  it("mint approves exactly price + fee, never unlimited", () => {
    const t = mintTx(M, U, 8n * E, 8n * E / 100n);
    expect(t.approval).toEqual({ token: TAC, spender: M, amount: 808n * E / 100n });
    expect(decodeFunctionData({ abi: tacForgeMintAbi, data: t.call.data })).toMatchObject({ functionName: "mint", args: [U] });
    expect(decodeFunctionData({ abi: erc20Abi, data: approveCall(t.approval).data }).args.map(String).map((x) => x.toLowerCase())).toEqual([M, String(808n * E / 100n)]);
  });

  it("refund approves the tokens back and quotes the full price", () => {
    const t = refundTx(M, T, 10_000n * E);
    expect(t.approval).toEqual({ token: T, spender: M, amount: 10_000n * E });
    expect(t.tacOut(8n * E, 8n * E / 100n)).toBe(808n * E / 100n);
    expect(decodeFunctionData({ abi: tacForgeMintAbi, data: t.call.data }).functionName).toBe("refund");
  });

  it("swap uses the 0.30% pool and enforces slippage", () => {
    const t = swapTx({ assetIn: TAC_ASSET_ID, assetOut: `0x${"01".repeat(32)}`, tokenIn: TAC, amountIn: 10n * E, quote: 1000n, slippageBps: 100, deadline: 99n, to: U });
    expect(t.call.to).toBe(AMM);
    expect(t.minOut).toBe(990n);
    const d = decodeFunctionData({ abi: ammAbi, data: t.call.data });
    expect(d.args.slice(2, 5)).toEqual([30, 10n * E, 990n]);
    expect(withSlippage(10_000n, 50)).toBe(9_950n);
  });

  it("create approves the launch fee read from chain", () => {
    const t = createTx(M, 20n * E, { name: "Moth", symbol: "MOTH", metadataURI: "" });
    expect(t.approval.amount).toBe(20n * E);
    expect(decodeFunctionData({ abi: tacForgeFactoryAbi, data: t.call.data }).functionName).toBe("createLaunch");
  });

});
