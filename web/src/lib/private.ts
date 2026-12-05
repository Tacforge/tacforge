/**
 * EXPERIMENTAL private mint (only when TACFORGE_EXPERIMENTAL_PRIVATE=1). A Tacit note exits TAC into a router escrow
 * that calls mint(to) and tips our activator, which then activates the exit. The recipe is encoded with Tacit's own
 * dapp library (vendored, MIT); proofs and notes stay in Tacit's app, which the user finishes the exit in.
 */
import { keccak_256 } from "@noble/hashes/sha3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { encodeFunctionData, type Address, type Hex } from "viem";
import { makeConfidentialRouter, type ExitRecipe } from "@/vendor/tacit/confidential-router.js";
import { tacForgeActivatorAbi, tacForgeMintAbi } from "./abis";
import { TAC, TAC_ASSET_ID } from "./tx";

export const ROUTER: Address = "0x000000005dA3E3B73726af3c774Deeb9472D4992";

export const tacitRouter = (chainId: number) =>
  makeConfidentialRouter({ secp: secp256k1, keccak256: keccak_256, sha256, cfg: { chainId, router: ROUTER } });

/** One private mint: approve PRICE+FEE to the launch and mint to `to`; push `tip` TAC to the activator; sweep the rest back to `to`. */
export function mintRecipe(o: { mint: Address; to: Address; price: bigint; fee: bigint; activator: Address; tip: bigint; deadline: bigint; nonce: bigint }): ExitRecipe {
  return {
    exitedAsset: TAC_ASSET_ID,
    feeAsset: TAC,
    finalRecipient: o.to,
    deadline: o.deadline,
    nonce: o.nonce,
    calls: [
      { target: o.mint, value: 0n, token: TAC, amount: o.price + o.fee, push: false, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "mint", args: [o.to] }) },
      { target: o.activator, value: 0n, token: TAC, amount: o.tip, push: true, data: encodeFunctionData({ abi: tacForgeActivatorAbi, functionName: "creditTip", args: [o.to] }) },
    ],
    sweepTokens: [TAC],
    minOuts: [0n],
  };
}

/** TAC the note must exit: the mint, its fee and the activator tip. */
export const recipeTotal = (r: ExitRecipe) => r.calls.reduce((s, c) => s + BigInt(c.amount), 0n);

/** The recipe in the activator service's JSON form (decimal strings). */
export const recipeJson = (r: ExitRecipe) => ({
  ...r, deadline: String(r.deadline), nonce: String(r.nonce), minOuts: r.minOuts.map(String),
  calls: r.calls.map((c) => ({ ...c, value: String(c.value), amount: String(c.amount) })),
});

export const escrowCall = (chainId: number, r: ExitRecipe): { to: Address; data: Hex } => ({ to: ROUTER, data: tacitRouter(chainId).escrowAddressForCalldata(r) as Hex });
