import { describe, expect, it } from "vitest";
import { encodeFunctionData, type Address } from "viem";
import { tacForgeActivatorAbi, tacForgeMintAbi } from "../../src/shared/abis.js";
import { TACIT } from "../../src/shared/config.js";
import { RecipeRejected, vetRecipe, type Recipe } from "../../src/activator/recipe.js";

const ACT = "0x00000000000000000000000000000000000000AC" as Address;
const LAUNCH = "0x00000000000000000000000000000000000000B1" as Address;
const USER = "0x00000000000000000000000000000000000000C1" as Address;
const ctx = { activator: ACT, nowSeconds: 1000n, isLaunch: async (a: Address) => a === LAUNCH };
const mintCall = { target: LAUNCH, value: 0n, token: TACIT.tac as Address, amount: 808n * 10n ** 16n, push: false, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "mint", args: [USER] }) };
const tipCall = { target: ACT, value: 0n, token: TACIT.tac as Address, amount: 3n * 10n ** 17n, push: true, data: encodeFunctionData({ abi: tacForgeActivatorAbi, functionName: "creditTip", args: [USER] }) };
const recipe = (o: Partial<Recipe> = {}): Recipe => ({
  exitedAsset: TACIT.tacAssetId, feeAsset: TACIT.tac as Address, finalRecipient: USER, deadline: 10_000n, nonce: 1n,
  calls: [mintCall, tipCall], sweepTokens: [TACIT.tac as Address], minOuts: [0n], ...o,
});

describe("vetRecipe", () => {
  it("accepts a TacForge mint plus a TAC tip", async () => {
    expect(await vetRecipe(recipe(), ctx)).toEqual({ promisedTip: 3n * 10n ** 17n, mints: 1 });
  });
  const bad: [string, Partial<Recipe>][] = [
    ["non-TAC exit", { exitedAsset: TACIT.ethAssetId }],
    ["deadline too soon", { deadline: 1050n }],
    ["no tip", { calls: [mintCall] }],
    ["no mint", { calls: [tipCall] }],
    ["unknown target", { calls: [{ ...mintCall, target: USER }, tipCall] }],
    ["wrong function on a launch", { calls: [{ ...mintCall, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "openRefunds" }) }, tipCall] }],
    ["wrong function on the activator", { calls: [mintCall, { ...tipCall, data: encodeFunctionData({ abi: tacForgeActivatorAbi, functionName: "activate", args: [{ exitedAsset: TACIT.tacAssetId, feeAsset: USER, finalRecipient: USER, deadline: 0n, nonce: 0n, calls: [], sweepTokens: [], minOuts: [] }] }) }] }],
    ["tip not pushed", { calls: [mintCall, { ...tipCall, push: false }] }],
    ["mint pushes TAC", { calls: [{ ...mintCall, push: true }, tipCall] }],
    ["sends ETH", { calls: [{ ...mintCall, value: 1n }, tipCall] }],
    ["recipient is the activator", { finalRecipient: ACT }],
  ];
  for (const [name, o] of bad) {
    it(`rejects: ${name}`, async () => {
      await expect(vetRecipe(recipe(o), ctx)).rejects.toBeInstanceOf(RecipeRejected);
    });
  }
});
