import { z } from "zod";
import { decodeFunctionData, getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { tacForgeActivatorAbi, tacForgeMintAbi } from "../shared/abis.js";
import { TACIT } from "../shared/config.js";

const address = z.string().refine((s) => isAddress(s), "not an address").transform((s) => getAddress(s));
const uint = z.string().regex(/^\d{1,78}$/).transform((s) => BigInt(s));
const hex = z.string().refine((s) => isHex(s), "hex").transform((s) => s as Hex);

export const recipeSchema = z.object({
  exitedAsset: hex,
  feeAsset: address,
  finalRecipient: address,
  deadline: uint,
  nonce: uint,
  calls: z
    .array(z.object({ target: address, value: uint, token: address, amount: uint, push: z.boolean(), data: hex }))
    .min(1)
    .max(4),
  sweepTokens: z.array(address).max(4),
  minOuts: z.array(uint).max(4),
});
export type Recipe = z.infer<typeof recipeSchema>;

export class RecipeRejected extends Error {}

/**
 * The bot only runs recipes it understands: TAC exits whose calls are TacForge mints and a tip to our activator.
 * Returns the tip the recipe promises (the simulation is still the source of truth before sending).
 */
export async function vetRecipe(
  r: Recipe,
  ctx: { activator: Address; isLaunch: (a: Address) => Promise<boolean>; nowSeconds: bigint },
): Promise<{ promisedTip: bigint; mints: number }> {
  if (r.exitedAsset.toLowerCase() !== TACIT.tacAssetId) throw new RecipeRejected("only TAC exits are supported");
  if (r.deadline < ctx.nowSeconds + 120n) throw new RecipeRejected("recipe deadline too soon");
  if (r.finalRecipient === ctx.activator) throw new RecipeRejected("final recipient can't be the activator");
  let promisedTip = 0n;
  let mints = 0;
  for (const c of r.calls) {
    if (c.value !== 0n) throw new RecipeRejected("calls may not send ETH");
    if (c.target === ctx.activator) {
      const d = safeDecode(tacForgeActivatorAbi, c.data);
      if (d?.functionName !== "creditTip") throw new RecipeRejected("only creditTip may be called on the activator");
      if (c.token !== TACIT.tac || !c.push) throw new RecipeRejected("the tip must be pushed in TAC");
      promisedTip += c.amount;
      continue;
    }
    if (!(await ctx.isLaunch(c.target))) throw new RecipeRejected(`call target ${c.target} is not a TacForge launch`);
    const d = safeDecode(tacForgeMintAbi, c.data);
    if (d?.functionName !== "mint") throw new RecipeRejected("only mint(to) may be called on a launch");
    if (c.token !== TACIT.tac || c.push) throw new RecipeRejected("a mint must approve TAC, not push it");
    mints++;
  }
  if (promisedTip === 0n) throw new RecipeRejected("the recipe pays no tip to the activator");
  if (mints === 0) throw new RecipeRejected("the recipe mints nothing");
  return { promisedTip, mints };
}

function safeDecode(abi: readonly unknown[], data: Hex) {
  try {
    return decodeFunctionData({ abi: abi as any, data });
  } catch {
    return undefined;
  }
}
