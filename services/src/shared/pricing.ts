import { parseAbi, type PublicClient } from "viem";
import { TACIT } from "./config.js";

const ammAbi = parseAbi(["function quoteSwap(bytes32 assetIn, bytes32 assetOut, uint32 feeBps, uint256 amountIn) view returns (uint256)"]);

/** TAC (wei) bought by `ethWei` in Tacit's own TAC/cETH public pool at the 30 bps tier. */
export async function ethToTac(client: PublicClient, ethWei: bigint): Promise<bigint> {
  if (ethWei === 0n) return 0n;
  return client.readContract({
    address: TACIT.publicAmm,
    abi: ammAbi,
    functionName: "quoteSwap",
    args: [TACIT.ethAssetId, TACIT.tacAssetId, 30, ethWei],
  });
}

/**
 * The TAC fee a relayer or activator needs to cover `gasUnits` at `gasPriceWei`, with a safety margin.
 * Pure, so it can be unit-tested: `tacPerEth` is the TAC (wei) one ETH buys.
 */
export function feeInTac(gasUnits: bigint, gasPriceWei: bigint, tacPerEth: bigint, marginBps: number): bigint {
  const ethCost = gasUnits * gasPriceWei;
  const tac = (ethCost * tacPerEth + 10n ** 18n - 1n) / 10n ** 18n; // round up
  return (tac * BigInt(10_000 + marginBps) + 9_999n) / 10_000n;
}
