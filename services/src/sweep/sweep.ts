import { erc20Abi, parseAbi, type Address, type Hash, type PublicClient, type WalletClient } from "viem";
import { tacForgeFactoryAbi } from "../shared/abis.js";
import { TACIT } from "../shared/config.js";

/**
 * Weekly surplus sweep for the relayer and activator wallet (docs/OPERATIONS.md §2, "Surplus sweep").
 *
 * The bot collects its fees in TAC and pays gas in ETH. It keeps only a fixed ETH gas buffer. Each sweep:
 *   1. swaps just enough of the TAC it collected into ETH, through Tacit's public AMM, to refill the buffer;
 *   2. sends every other TAC to the community Treasury, which lists it as "Relayer surplus".
 * Nothing goes to the team: the margin above gas ends up in the Treasury.
 */

const poolAbi = parseAbi([
  "function assets(bytes32 assetId) view returns (bool registered, address underlying, uint256 unitScale, bytes32 crossChainLink, bool poolMinted, uint8 decimals)",
]);
const ammAbi = parseAbi([
  "function quoteSwap(bytes32 assetIn, bytes32 assetOut, uint32 feeBps, uint256 amountIn) view returns (uint256)",
  "function swapPublic(bytes32 assetIn, bytes32 assetOut, uint32 feeBps, uint256 amountIn, uint256 minAmountOut, uint64 deadline, address to) payable returns (uint256)",
]);
const POOL_FEE_BPS = 30;

export type SweepInputs = {
  ethWei: bigint; // bot's ETH now
  tacWei: bigint; // bot's TAC now (all of it is collected fees: the bot never holds TAC for any other reason)
  bufferWei: bigint; // the ETH gas buffer to keep
  tacPerEth: bigint; // TAC (wei) one ETH buys in Tacit's TAC/ETH pool
  unitScale: bigint; // TAC amounts sent into the pool must be multiples of this
  swapMarginBps: number; // extra TAC swapped to cover the pool fee and price impact
  minSweepTac: bigint; // below this, a transfer isn't worth its gas
};

export type SweepPlan = {
  ethShortWei: bigint; // how far below the buffer the wallet is
  swapTac: bigint; // TAC to swap into ETH
  sweepTac: bigint; // TAC to send to the Treasury
  uncovered: boolean; // true if this week's fees didn't cover the gas spent (the buffer can't be fully refilled)
};

/** Pure: what one sweep should do. Unit-tested. */
export function planSweep(i: SweepInputs): SweepPlan {
  const ethShortWei = i.ethWei < i.bufferWei ? i.bufferWei - i.ethWei : 0n;
  const usable = (i.tacWei / i.unitScale) * i.unitScale;
  let swapTac = 0n;
  let uncovered = false;
  if (ethShortWei > 0n) {
    const raw = (ethShortWei * i.tacPerEth * BigInt(10_000 + i.swapMarginBps) + 10n ** 18n * 10_000n - 1n) / (10n ** 18n * 10_000n);
    const needed = ((raw + i.unitScale - 1n) / i.unitScale) * i.unitScale;
    uncovered = needed > usable;
    swapTac = uncovered ? usable : needed;
  }
  const rest = i.tacWei - swapTac;
  return { ethShortWei, swapTac, sweepTac: rest >= i.minSweepTac ? rest : 0n, uncovered };
}

export async function readSweepInputs(client: PublicClient, bot: Address, o: { bufferWei: bigint; minSweepTac: bigint; swapMarginBps?: number }): Promise<SweepInputs> {
  const [ethWei, tacWei, tacPerEth, asset] = await Promise.all([
    client.getBalance({ address: bot }),
    client.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [bot] }),
    client.readContract({ address: TACIT.publicAmm, abi: ammAbi, functionName: "quoteSwap", args: [TACIT.ethAssetId, TACIT.tacAssetId, POOL_FEE_BPS, 10n ** 18n] }),
    client.readContract({ address: TACIT.pool, abi: poolAbi, functionName: "assets", args: [TACIT.tacAssetId] }),
  ]);
  return { ethWei, tacWei, bufferWei: o.bufferWei, tacPerEth, unitScale: asset[2], swapMarginBps: o.swapMarginBps ?? 300, minSweepTac: o.minSweepTac };
}

/**
 * Refuses to sweep anywhere but the factory's own immutable Treasury, so a wrong TREASURY_ADDRESS in the
 * config can't send the surplus somewhere else.
 */
export async function treasuryOf(client: PublicClient, factory: Address): Promise<Address> {
  return client.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "TREASURY" }) as Promise<Address>;
}

export async function executeSweep(
  client: PublicClient, wallet: WalletClient & { account: { address: Address } }, plan: SweepPlan,
  o: { treasury: Address; slippageBps: number },
): Promise<{ swapTx?: Hash; sweepTx?: Hash; ethOut?: bigint }> {
  const out: { swapTx?: Hash; sweepTx?: Hash; ethOut?: bigint } = {};
  const me = wallet.account.address;
  const send = async (req: Parameters<PublicClient["simulateContract"]>[0]) => {
    const { request } = await client.simulateContract({ ...req, account: me } as Parameters<PublicClient["simulateContract"]>[0]);
    const hash = await wallet.writeContract(request as Parameters<typeof wallet.writeContract>[0]);
    const r = await client.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`transaction ${hash} reverted`);
    return hash;
  };
  if (plan.swapTac > 0n) {
    const quote = await client.readContract({ address: TACIT.publicAmm, abi: ammAbi, functionName: "quoteSwap", args: [TACIT.tacAssetId, TACIT.ethAssetId, POOL_FEE_BPS, plan.swapTac] });
    const minOut = (quote * BigInt(10_000 - o.slippageBps)) / 10_000n;
    const block = await client.getBlock();
    await send({ address: TACIT.tac, abi: erc20Abi, functionName: "approve", args: [TACIT.publicAmm, plan.swapTac] }); // exact amount
    const before = await client.getBalance({ address: me });
    out.swapTx = await send({ address: TACIT.publicAmm, abi: ammAbi, functionName: "swapPublic",
      args: [TACIT.tacAssetId, TACIT.ethAssetId, POOL_FEE_BPS, plan.swapTac, minOut, block.timestamp + 600n, me] });
    out.ethOut = (await client.getBalance({ address: me })) - before; // net of the swap's own gas
  }
  if (plan.sweepTac > 0n) {
    out.sweepTx = await send({ address: TACIT.tac, abi: erc20Abi, functionName: "transfer", args: [o.treasury, plan.sweepTac] });
  }
  return out;
}
