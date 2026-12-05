import "server-only";
import { connection } from "next/server";
import { createPublicClient, defineChain, fallback, erc20Abi, getAddress, http, parseAbi, parseAbiItem, zeroAddress, type Address, type Hex } from "viem";
import { mainnet } from "viem/chains";
import { tacForgeFactoryAbi, tacForgeMintAbi, tacForgeTokenAbi, treasuryAbi } from "./abis";
import { siteConfig, TACIT, type SiteConfig } from "./config";
import { isBotWallet, isTestLaunch } from "./team";
import { isLiveMainnet } from "./live";
import { launchStatus, type LaunchStatus } from "./status";
import { rugCheck, type RugCheck } from "./rugcheck";
import { classifyOwner, type OwnerInfo } from "./owner";
import { MAINNET_PUBLIC_RPCS, PREVIEW, TREASURY_SAFE } from "./prelaunch";
import { previewLaunches } from "./fixtures";

import { GRADUATION_BOUNTY } from "./economics";
export { MINTS, MINT_SIZE } from "./economics";
export const TOTAL_SUPPLY = 21_000_000n * 10n ** 18n;
export const UNIT_SCALE = 10n ** 10n;
/** Extra gas the 1,050th mint spends on graduation (r7 mainnet fork). */
export const GRADUATION_EXTRA_GAS = 400_293n; // mainnet-fork measurement, test_fork_graduationGasIsCoveredByTheBounty
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;

const poolAbi = parseAbi([
  "function successor() view returns (address)",
  "function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)",
]);
const safeAbi = parseAbi(["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])", "function VERSION() view returns (string)"]);
const ownableAbi = parseAbi(["function owner() view returns (address)"]);

/** The Treasury's owner, read live: a Safe's threshold and signers, or why it isn't a multisig. */
export async function readTreasuryOwner(): Promise<OwnerInfo | null> {
  await connection();
  const cfg = siteConfig();
  // Preview: the Treasury contract isn't deployed; its owner will be the Safe, read live from mainnet.
  if (PREVIEW) return readSafe(mainnetClient(), getAddress(TREASURY_SAFE));
  if (!cfg.treasury) return null;
  const c = client(cfg);
  const address = getAddress(await c.readContract({ address: cfg.treasury, abi: ownableAbi, functionName: "owner" }));
  return readSafe(c, address);
}

/** Read-only Ethereum mainnet through public RPCs (preview mode: the Treasury Safe). */
export function mainnetClient() {
  return createPublicClient({ chain: mainnet, transport: fallback(MAINNET_PUBLIC_RPCS.map((u) => http(u.trim(), { timeout: 10_000, retryCount: 1 }))) });
}

/** The Treasury Safe as it is on mainnet now: owners, threshold, ETH and TAC balance (preview mode). */
export async function readPreviewSafe() {
  await connection();
  const c = mainnetClient();
  const address = getAddress(TREASURY_SAFE);
  const [owner, eth, tacBal, block] = await Promise.all([
    readSafe(c, address),
    c.getBalance({ address }),
    c.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
    c.getBlockNumber(),
  ]);
  return { owner, eth, tac: tacBal, block };
}

async function readSafe(c: ReturnType<typeof createPublicClient>, address: Address): Promise<OwnerInfo> {
  const code = await c.getCode({ address });
  const hasCode = !!code && code !== "0x";
  const opt = <T,>(p: Promise<T>) => p.then((v) => v, () => null);
  const [threshold, owners, version] = hasCode
    ? await Promise.all([
        opt(c.readContract({ address, abi: safeAbi, functionName: "getThreshold" })),
        opt(c.readContract({ address, abi: safeAbi, functionName: "getOwners" })),
        opt(c.readContract({ address, abi: safeAbi, functionName: "VERSION" })),
      ])
    : [null, null, null];
  return classifyOwner({ address, hasCode, threshold, owners: owners ? owners.map((o) => getAddress(o)) : null, version });
}

const ammAbi = parseAbi(["function quoteSwap(bytes32,bytes32,uint32,uint256) view returns (uint256)"]);

export function client(cfg: SiteConfig = siteConfig()) {
  const chain = cfg.chainId === 1 ? mainnet : defineChain({
    id: cfg.chainId, name: `chain ${cfg.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.rpcUrl] } }, contracts: { multicall3: { address: MULTICALL3 } },
  });
  return createPublicClient({ chain, transport: http(cfg.rpcUrl, { timeout: 15_000, retryCount: 2 }) });
}

export type Head = { number: bigint; timestamp: bigint; chainId: number; live: boolean };

/** Latest block (chain time is the only clock the site uses) and whether this is live mainnet. */
export async function head(): Promise<Head> {
  await connection();
  if (PREVIEW) return { number: 0n, timestamp: BigInt(Math.floor(Date.now() / 1000)), chainId: 1, live: false };
  const cfg = siteConfig();
  const c = client(cfg);
  const [block, chainId] = await Promise.all([c.getBlock({ blockTag: "latest" }), c.getChainId().catch(() => null)]);
  return {
    number: block.number, timestamp: block.timestamp, chainId: chainId ?? cfg.chainId,
    live: isLiveMainnet({ network: cfg.network, configuredChainId: cfg.chainId, rpcChainId: chainId, factory: cfg.factory }),
  };
}

export type PoolState = { tacReserve: bigint; tokenReserve: bigint; totalShares: bigint; feeBps: number } | null;
/** One point of a launch's price history: the price of one 10,000-token mint's worth, in TAC wei. */
export type PricePoint = { t: number; tacPerMint: bigint };

export type Launch = {
  mint: Address;
  token: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  creator: Address;
  price: bigint;
  fee: bigint;
  minted: bigint;
  graduated: boolean;
  refunding: boolean;
  deadline: bigint;
  createdAt: bigint;
  status: LaunchStatus;
  lpShares: bigint;
  pool: PoolState;
  rug: RugCheck;
  escrowTac: bigint;
  tokenAssetId: Hex;
  poolId: Hex;
  /** One of the team's own test launches (src/lib/team.ts). */
  test: boolean;
  /** When it sold out (0 until then). Sold out, not graduated, not refunding: graduation pending (G16). */
  soldOutAt: bigint;
  /** A PREVIEW=1 example (src/lib/fixtures.ts), never a real token. */
  example: boolean;
  /** Sepolia only: made by the TESTNET-ONLY 30-minute factory. */
  shortWindow?: boolean;
};

/** Every launch the factory has made (on Sepolia also the testnet-only 30-minute factory), read at one block. */
export async function readLaunches(): Promise<{ head: Head; launches: Launch[] }> {
  const h = await head();
  if (PREVIEW) return { head: h, launches: previewLaunches(h.timestamp).launches };
  const cfg = siteConfig();
  if (!cfg.factory) return { head: h, launches: [] };
  const c = client(cfg);
  const blockNumber = h.number;
  const out: Launch[] = [];
  for (const factory of [cfg.factory, ...cfg.extraFactories]) {
    const count = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launchCount", blockNumber });
    const mints = (await c.multicall({
      allowFailure: false, blockNumber,
      contracts: Array.from({ length: Number(count) }, (_, i) => ({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [BigInt(i)] }) as const),
    })) as Address[];
    out.push(...(await Promise.all(mints.map((m) => readOne(c, cfg, m, h, factory)))));
  }
  return { head: h, launches: out };
}

export async function readLaunch(mint: Address): Promise<{ head: Head; launch: Launch | null }> {
  const h = await head();
  if (PREVIEW) return { head: h, launch: previewLaunches(h.timestamp).launches.find((l) => l.mint === getAddress(mint)) ?? null };
  const cfg = siteConfig();
  if (!cfg.factory) return { head: h, launch: null };
  const c = client(cfg);
  for (const factory of [cfg.factory, ...cfg.extraFactories]) {
    const known = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "isLaunch", args: [mint], blockNumber: h.number });
    if (known) return { head: h, launch: await readOne(c, cfg, mint, h, factory) };
  }
  return { head: h, launch: null };
}

async function readOne(c: ReturnType<typeof client>, cfg: SiteConfig, mint: Address, h: Head, factory: Address): Promise<Launch> {
  const blockNumber = h.number;
  const m = { address: mint, abi: tacForgeMintAbi } as const;
  const [token, metadataURI, creator, price, fee, minted, graduated, refunding, deadline, duration, lpShares, poolId, mintFactory, tokenAssetId, soldOutAt] =
    (await c.multicall({
      allowFailure: false, blockNumber,
      contracts: [
        { ...m, functionName: "TOKEN" }, { ...m, functionName: "metadataURI" }, { ...m, functionName: "CREATOR" },
        { ...m, functionName: "PRICE" }, { ...m, functionName: "FEE" }, { ...m, functionName: "minted" },
        { ...m, functionName: "graduated" }, { ...m, functionName: "refunding" }, { ...m, functionName: "DEADLINE" },
        { ...m, functionName: "MINT_DURATION" }, { ...m, functionName: "lpShares" }, { ...m, functionName: "POOL_ID" },
        { ...m, functionName: "FACTORY" }, { ...m, functionName: "TOKEN_ASSET_ID" }, { ...m, functionName: "soldOutAt" },
      ],
    })) as [Address, string, Address, bigint, bigint, bigint, boolean, boolean, bigint, bigint, bigint, Hex, Address, Hex, bigint];
  const t = { address: token, abi: tacForgeTokenAbi } as const;
  const [name, symbol, totalSupply, unlocked, tokenMint, escrowTac, successor, factoryKnows, pools] = (await c.multicall({
    allowFailure: false, blockNumber,
    contracts: [
      { ...t, functionName: "name" }, { ...t, functionName: "symbol" }, { ...t, functionName: "totalSupply" },
      { ...t, functionName: "unlocked" }, { ...t, functionName: "MINT" },
      { address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [mint] },
      { address: TACIT.pool, abi: poolAbi, functionName: "successor" },
      { address: factory, abi: tacForgeFactoryAbi, functionName: "isLaunch", args: [mint] },
      { address: TACIT.pool, abi: poolAbi, functionName: "pools", args: [poolId] },
    ],
  })) as [string, string, bigint, boolean, Address, bigint, Address, boolean, readonly [boolean, Hex, Hex, bigint, bigint, number, bigint]];

  let pool: PoolState = null;
  if (pools[0]) {
    const tacIsA = pools[1].toLowerCase() === TACIT.tacAssetId;
    pool = { tacReserve: (tacIsA ? pools[3] : pools[4]) * UNIT_SCALE, tokenReserve: (tacIsA ? pools[4] : pools[3]) * UNIT_SCALE, totalShares: pools[6], feeBps: pools[5] };
  }
  const status = launchStatus({ graduated, refunding, deadline, now: h.timestamp, poolRetired: successor !== zeroAddress, soldOutAt });
  return {
    mint: getAddress(mint), token: getAddress(token), name, symbol, metadataURI, creator, price, fee, minted, graduated, refunding,
    deadline, createdAt: deadline - duration, status, lpShares, pool, escrowTac, tokenAssetId, poolId,
    test: isTestLaunch(cfg.chainId, mint), shortWindow: factory !== cfg.factory, soldOutAt, example: false,
    rug: rugCheck({
      factoryKnows, mintFactory, factory: factory, tokenMint, mint, totalSupply, unlocked, graduated, lpShares,
      poolTotalShares: pool?.totalShares ?? 0n, price, fee, block: blockNumber,
    }),
  };
}

/** What graduation gas costs right now, in TAC (priced by Tacit's own TAC/ETH pool), against the fixed bounty. */
export async function graduationGas(): Promise<{ gasPriceWei: bigint; costTac: bigint; bounty: bigint }> {
  await connection();
  if (PREVIEW) return { gasPriceWei: 0n, costTac: 0n, bounty: GRADUATION_BOUNTY };
  const c = client();
  const gasPriceWei = await c.getGasPrice();
  const eth = GRADUATION_EXTRA_GAS * gasPriceWei;
  const costTac = eth === 0n ? 0n : await c.readContract({ address: TACIT.publicAmm, abi: ammAbi, functionName: "quoteSwap", args: [TACIT.ethAssetId, TACIT.tacAssetId, 30, eth] }).catch(() => 0n);
  return { gasPriceWei, costTac, bounty: GRADUATION_BOUNTY };
}

export type TreasuryEntry = { kind: "launch-fee" | "mint-fees" | "relayer-surplus" | "other-in" | "spend"; amount: bigint; token: Address; counterparty: Address; label: string; tx: Hex; block: bigint; timestamp: bigint };

/** Treasury balance and its full history, from chain logs only. */
export async function readTreasury() {
  const h = await head();
  const cfg = siteConfig();
  if (!cfg.treasury || !cfg.factory) return { head: h, treasury: null };
  const c = client(cfg);
  const [balance, owner, { launches }] = await Promise.all([
    c.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [cfg.treasury], blockNumber: h.number }),
    c.readContract({ address: cfg.treasury, abi: treasuryAbi, functionName: "owner", blockNumber: h.number }),
    readLaunches(),
  ]);
  const bySymbol = new Map(launches.map((l) => [l.mint.toLowerCase(), l.symbol]));
  const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 amount)");
  const withdrawn = parseAbiItem("event Withdrawn(address indexed token, address indexed to, uint256 amount)");
  const created = tacForgeFactoryAbi.find((x) => x.type === "event" && x.name === "LaunchCreated")!;
  const [ins, outs, launchLogs] = await Promise.all([
    getLogsChunked(c, { address: TACIT.tac, event: transfer, args: { to: cfg.treasury } }, cfg.fromBlock, h.number),
    getLogsChunked(c, { address: cfg.treasury, event: withdrawn }, cfg.fromBlock, h.number),
    getLogsChunked(c, { address: cfg.factory, event: created }, cfg.fromBlock, h.number),
  ]);
  // The factory pulls the launch fee straight from the creator, so a fee is recognised by the LaunchCreated event in
  // the same transaction (direct and relayed launches alike), not by the Transfer's sender.
  const launchTx = new Map<string, string>(launchLogs.map((l) => [l.transactionHash, bySymbol.get(String(l.args.mint).toLowerCase()) ?? "?"]));
  const blocks = new Map<bigint, bigint>();
  for (const l of [...ins, ...outs]) blocks.set(l.blockNumber, 0n);
  await Promise.all([...blocks.keys()].map(async (b) => blocks.set(b, (await c.getBlock({ blockNumber: b })).timestamp)));
  const entries: TreasuryEntry[] = [
    ...ins.map((l): TreasuryEntry => {
      const from = getAddress(l.args.from as Address);
      const sym = bySymbol.get(from.toLowerCase());
      const launched = launchTx.get(l.transactionHash);
      const kind: TreasuryEntry["kind"] = launched ? "launch-fee" : sym ? "mint-fees" : isBotWallet(cfg.chainId, from) ? "relayer-surplus" : "other-in";
      const label = { "launch-fee": `Launch fee, ${launched}`, "mint-fees": `Mint fees at graduation, ${sym}`, "relayer-surplus": "Relayer surplus", "other-in": "Transfer in", spend: "Spend" }[kind];
      return { kind, amount: l.args.amount as bigint, token: TACIT.tac as Address, counterparty: from, label, tx: l.transactionHash, block: l.blockNumber, timestamp: blocks.get(l.blockNumber)! };
    }),
    ...outs.map((l): TreasuryEntry => ({ kind: "spend", amount: l.args.amount as bigint, token: getAddress(l.args.token as Address), counterparty: getAddress(l.args.to as Address), label: "Spend", tx: l.transactionHash, block: l.blockNumber, timestamp: blocks.get(l.blockNumber)! })),
  ].sort((a, b) => (a.block === b.block ? 0 : a.block > b.block ? -1 : 1));
  const received = entries.filter((e) => e.kind !== "spend").reduce((s, e) => s + e.amount, 0n);
  const spent = entries.filter((e) => e.kind === "spend" && e.token === TACIT.tac).reduce((s, e) => s + e.amount, 0n);
  return { head: h, treasury: { address: cfg.treasury, owner, balance, received, spent, entries } };
}

/**
 * A graduated launch's price history. Tacit's pool and AMM emit no swap event, so the history is built from the chain
 * itself: every block in which the launch's token moved into or out of Tacit's pool (a swap, or a liquidity change),
 * with the pool's reserves read at that block. At most the latest 60 points.
 */
export async function readPriceHistory(l: Launch): Promise<PricePoint[]> {
  const h = await head();
  if (PREVIEW) return previewLaunches(h.timestamp).history[l.mint] ?? [];
  if (!l.graduated) return [];
  const cfg = siteConfig();
  const c = client(cfg);
  const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 amount)");
  const [ins, outs] = await Promise.all([
    getLogsChunked(c, { address: l.token, event: transfer, args: { to: TACIT.pool } }, cfg.fromBlock, h.number),
    getLogsChunked(c, { address: l.token, event: transfer, args: { from: TACIT.pool } }, cfg.fromBlock, h.number),
  ]);
  const blocks = [...new Set([...ins, ...outs].map((x) => x.blockNumber))].sort((a, b) => (a < b ? -1 : 1)).slice(-60);
  const points = await Promise.all(blocks.map(async (b) => {
    const [p, blk] = await Promise.all([
      c.readContract({ address: TACIT.pool, abi: poolAbi, functionName: "pools", args: [l.poolId], blockNumber: b }),
      c.getBlock({ blockNumber: b }),
    ]);
    if (!p[0]) return null;
    const tacIsA = p[1].toLowerCase() === TACIT.tacAssetId;
    const [tacR, tokR] = tacIsA ? [p[3], p[4]] : [p[4], p[3]];
    return tokR === 0n ? null : { t: Number(blk.timestamp), tacPerMint: (tacR * MINT_SIZE_WEI) / tokR };
  }));
  return points.filter((x): x is PricePoint => x !== null);
}
const MINT_SIZE_WEI = 10_000n * 10n ** 18n;

/** One mint, for the mint history table. */
export type MintEvent = { n: number; to: Address; t: number; tx: Hex | null };

/** The latest mints of a launch, newest first (at most 12), from its Minted events. */
export async function readMintHistory(l: Launch): Promise<MintEvent[]> {
  const h = await head();
  if (PREVIEW) return previewLaunches(h.timestamp).mints[l.mint] ?? [];
  const cfg = siteConfig();
  const c = client(cfg);
  const minted = tacForgeMintAbi.find((x) => x.type === "event" && x.name === "Minted")!;
  const logs = await getLogsChunked(c, { address: l.mint, event: minted }, cfg.fromBlock, h.number);
  const last = logs.slice(-12).reverse();
  const times = new Map<bigint, number>();
  await Promise.all([...new Set(last.map((x) => x.blockNumber))].map(async (b) => times.set(b, Number((await c.getBlock({ blockNumber: b })).timestamp))));
  return last.map((x) => ({ n: Number(x.args.mintNumber as bigint), to: getAddress(x.args.to as Address), t: times.get(x.blockNumber)!, tx: x.transactionHash }));
}

/** The fields of a decoded log this file uses. */
type RawLog = { transactionHash: Hex; blockNumber: bigint; args: Record<string, unknown> };

/** getLogs in block windows, because public RPCs cap the range of one query. */
async function getLogsChunked(c: ReturnType<typeof client>, q: Omit<Parameters<ReturnType<typeof client>["getLogs"]>[0] & object, "fromBlock" | "toBlock" | "blockHash">, from: bigint, to: bigint, step = 50_000n): Promise<RawLog[]> {
  const out: RawLog[] = [];
  for (let a = from; a <= to; a += step) {
    const b = a + step - 1n < to ? a + step - 1n : to;
    out.push(...((await c.getLogs({ ...q, fromBlock: a, toBlock: b } as Parameters<ReturnType<typeof client>["getLogs"]>[0])) as unknown as RawLog[]));
  }
  return out;
}
