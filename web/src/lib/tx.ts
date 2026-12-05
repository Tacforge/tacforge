/**
 * Transaction builders. Pure: each returns {to, data} plus what it needs approved, so every call the site can send is
 * unit-tested and simulated on the local fork (tests/tx.fork.test.ts) before a wallet ever sees it.
 */
import { encodeFunctionData, erc20Abi, parseAbi, type Address, type Hex } from "viem";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "./abis";

import { TACIT } from "./tacit";

/** Tacit's addresses for this build's network (./tacit.ts): mainnet, or Sepolia for the testnet demo. */
export const TAC = TACIT.tac as Address;
export const AMM = TACIT.publicAmm as Address;
export const TAC_ASSET_ID = TACIT.tacAssetId as Hex;
export const POOL_FEE_BPS = 30;
import { MINT_SIZE } from "./economics";
export { MINT_SIZE };

export const ammAbi = parseAbi([
  "function swapPublic(bytes32 assetIn, bytes32 assetOut, uint32 feeBps, uint256 amountIn, uint256 minAmountOut, uint64 deadline, address to) payable returns (uint256)",
  "function quoteSwap(bytes32 assetIn, bytes32 assetOut, uint32 feeBps, uint256 amountIn) view returns (uint256)",
]);

export type Call = { to: Address; data: Hex };
export type Approval = { token: Address; spender: Address; amount: bigint };

export const approveCall = (a: Approval): Call => ({ to: a.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [a.spender, a.amount] }) });

/** One mint: approve exactly PRICE + FEE (never unlimited), then mint(to). */
export function mintTx(mint: Address, to: Address, price: bigint, fee: bigint): { approval: Approval; call: Call } {
  return {
    approval: { token: TAC, spender: mint, amount: price + fee },
    call: { to: mint, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "mint", args: [to] }) },
  };
}

/** Refund `amount` tokens: approve the launch to take them back, then refund. Opens refunds if nobody has yet. */
export function refundTx(mint: Address, token: Address, amount: bigint): { approval: Approval; call: Call; tacOut: (price: bigint, fee: bigint) => bigint } {
  return {
    approval: { token, spender: mint, amount },
    call: { to: mint, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "refund", args: [amount] }) },
    tacOut: (price, fee) => (amount * (price + fee)) / MINT_SIZE,
  };
}

/** Minimum output after slippage, in basis points. */
export const withSlippage = (quote: bigint, bps: number) => (quote * BigInt(10_000 - bps)) / 10_000n;

/** A public swap through Tacit's AMM at the launch pool's fee tier. */
export function swapTx(o: { assetIn: Hex; assetOut: Hex; tokenIn: Address; amountIn: bigint; quote: bigint; slippageBps: number; deadline: bigint; to: Address }): { approval: Approval; call: Call; minOut: bigint } {
  const minOut = withSlippage(o.quote, o.slippageBps);
  return {
    approval: { token: o.tokenIn, spender: AMM, amount: o.amountIn },
    call: { to: AMM, data: encodeFunctionData({ abi: ammAbi, functionName: "swapPublic", args: [o.assetIn, o.assetOut, POOL_FEE_BPS, o.amountIn, minOut, o.deadline, o.to] }) },
    minOut,
  };
}

/** Create a launch: approve the factory's LAUNCH_FEE (read from chain) to the factory, then createLaunch. */
export function createTx(factory: Address, launchFee: bigint, p: { name: string; symbol: string; metadataURI: string }): { approval: Approval; call: Call } {
  return {
    approval: { token: TAC, spender: factory, amount: launchFee },
    call: { to: factory, data: encodeFunctionData({ abi: tacForgeFactoryAbi, functionName: "createLaunch", args: [p] }) },
  };
}


