/**
 * r10 gas measurement under TODAY's mainnet rules: real transactions on a local anvil fork of Ethereum mainnet
 * (nothing is sent to mainnet). Uses anvil's public development accounts only. Whole-transaction gas from receipts.
 *
 *   anvil --fork-url <mainnet rpc> --chain-id 31337 --port 8546
 *   (deploy with script/Deploy.s.sol to it, then)
 *   FACTORY=0x... NEXT_PUBLIC_TACFORGE_CHAIN_ID= npx tsx scripts/gas/measure-fork.ts
 *
 * Steps: create a launch; first and repeat mints; the graduating mint sent with exactly the node's gas estimate (what a
 * wallet does); a buy and a 100% sell; a launch whose graduation fails (the AMM's code is swapped for a reverting stub
 * on the local fork only, then restored) and its retryGraduation; a launch left to expire (time fast-forwarded) and refunds.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient, createTestClient, createWalletClient, http, parseEther, erc20Abi, parseAbi, decodeEventLog, encodeFunctionData,
  type Address, type Hex,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { approveCall, createTx, mintTx, refundTx, swapTx, TAC, TAC_ASSET_ID, AMM, type Call } from "../../src/lib/tx";
import { quoteExactIn, sellAmount, SLIPPAGE } from "../../src/lib/quote";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "../../src/lib/abis";
import { TACIT_MAINNET } from "../../src/lib/tacit";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
const FACTORY = process.env.FACTORY as Address;
const OUT = resolve(__dirname, "../../../docs/r10/gas-mainnet-fork.json");
if (TAC !== TACIT_MAINNET.tac) throw new Error("build for mainnet addresses (unset NEXT_PUBLIC_TACFORGE_CHAIN_ID)");

const chain = { ...foundry, id: 31337 };
const pub = createPublicClient({ chain, transport: http(RPC) });
const test = createTestClient({ chain, mode: "anvil", transport: http(RPC) });
// anvil's well-known public development mnemonic: no real funds anywhere.
const acct = (i: number) => mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: i });
const wc = (i: number) => createWalletClient({ account: acct(i), chain, transport: http(RPC) });
const poolAbi = parseAbi(["function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)"]);
const tacMintAbi = parseAbi(["function mint(address to, uint256 amount)"]);

const results: Record<string, { gas: string; note?: string }> = {};
async function send(label: string | null, i: number, c: Call, gas?: bigint) {
  const g = gas ?? (await pub.estimateGas({ account: acct(i), to: c.to, data: c.data }));
  const hash = await wc(i).sendTransaction({ to: c.to, data: c.data, gas: g });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label ?? "tx"} reverted`);
  if (label) { results[label] = { gas: r.gasUsed.toString(), note: gas ? undefined : `sent with the node's estimate (${g})` }; console.log(label.padEnd(44), r.gasUsed); }
  return r;
}

async function fundTac(to: Address, amount: bigint) {
  await test.impersonateAccount({ address: TACIT_MAINNET.pool as Address });
  await test.setBalance({ address: TACIT_MAINNET.pool as Address, value: parseEther("1") });
  const w = createWalletClient({ account: TACIT_MAINNET.pool as Address, chain, transport: http(RPC) });
  const h = await w.writeContract({ address: TAC, abi: tacMintAbi, functionName: "mint", args: [to, amount] });
  await pub.waitForTransactionReceipt({ hash: h });
  await test.stopImpersonatingAccount({ address: TACIT_MAINNET.pool as Address });
}

async function launch(label: string | null, name: string, symbol: string) {
  const { approval, call } = createTx(FACTORY, parseEther("20"), { name, symbol, metadataURI: "" });
  await send(null, 0, approveCall(approval));
  await send(label, 0, call);
  const n = await pub.readContract({ address: FACTORY, abi: tacForgeFactoryAbi, functionName: "launchCount" });
  const mint = await pub.readContract({ address: FACTORY, abi: tacForgeFactoryAbi, functionName: "launches", args: [n - 1n] });
  const token = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "TOKEN" });
  return { mint, token };
}

const PRICE = parseEther("0.25"), FEE = parseEther("0.0025");

/** `n` mints from account 1 (a repeat minter), after one approval. */
async function mintMany(mint: Address, n: number, label?: string) {
  await send(null, 1, approveCall({ token: TAC, spender: mint, amount: (PRICE + FEE) * BigInt(n) }));
  let nonce = await pub.getTransactionCount({ address: acct(1).address });
  const hashes: Hex[] = [];
  for (let k = 0; k < n; k++) {
    const { call } = mintTx(mint, acct(1).address, PRICE, FEE);
    hashes.push(await wc(1).sendTransaction({ to: call.to, data: call.data, gas: 400_000n, nonce: nonce++ }));
  }
  const rs = await Promise.all(hashes.map((hash) => pub.waitForTransactionReceipt({ hash })));
  if (rs.some((r) => r.status !== "success")) throw new Error("a mint reverted");
  if (label) { results[label] = { gas: rs[rs.length - 1].gasUsed.toString() }; console.log(label.padEnd(44), rs[rs.length - 1].gasUsed); }
}

async function reserves(mint: Address) {
  const poolId = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "POOL_ID" });
  const p = await pub.readContract({ address: TACIT_MAINNET.pool as Address, abi: poolAbi, functionName: "pools", args: [poolId] });
  const tacIsA = p[1].toLowerCase() === TAC_ASSET_ID.toLowerCase();
  return { tac: (tacIsA ? p[3] : p[4]) * 10n ** 10n, token: (tacIsA ? p[4] : p[3]) * 10n ** 10n, feeBps: p[5] };
}

(async () => {
  if (Number(await pub.getChainId()) !== 31337) throw new Error("local fork only");
  for (const i of [0, 1, 2, 3, 4]) await fundTac(acct(i).address, parseEther("1000"));

  // 1. Launch, mints, graduation.
  const a = await launch("create a launch", "Gas Fork A", "GASA");
  // A minter's first mint (a new token holder, a new TAC allowance) vs a repeat mint.
  await send(null, 2, approveCall({ token: TAC, spender: a.mint, amount: PRICE + FEE }));
  await send("mint: a wallet's first mint", 2, mintTx(a.mint, acct(2).address, PRICE, FEE).call);
  await mintMany(a.mint, 1048, "mint: a repeat mint (typical)");
  // The 1,050th: sent with exactly the node's estimate, as a wallet would.
  await send(null, 3, approveCall({ token: TAC, spender: a.mint, amount: PRICE + FEE }));
  const last = await send("graduating mint (1,050th), wallet estimate", 3, mintTx(a.mint, acct(3).address, PRICE, FEE).call);
  const evs = last.logs.flatMap((l) => { try { return [decodeEventLog({ abi: tacForgeMintAbi, data: l.data, topics: l.topics }).eventName]; } catch { return []; } });
  if (!evs.includes("Graduated")) throw new Error("graduation did not fire with the estimated gas");
  results["graduating mint (1,050th), wallet estimate"].note += `; events: ${evs.join(", ")}`;

  // 2. Buy and 100% sell, with the site's builders.
  const tokenAssetId = await pub.readContract({ address: a.mint, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" });
  let r = await reserves(a.mint);
  let ts = (await pub.getBlock()).timestamp;
  const bq = quoteExactIn({ amountIn: parseEther("10"), reserveIn: r.tac, reserveOut: r.token, feeBps: r.feeBps, slippageBps: SLIPPAGE.defaultBps });
  const b = swapTx({ assetIn: TAC_ASSET_ID, assetOut: tokenAssetId, tokenIn: TAC, amountIn: bq.amountIn, quote: bq.amountOut, slippageBps: SLIPPAGE.defaultBps, deadline: ts + 600n, to: acct(4).address });
  await send(null, 4, approveCall(b.approval));
  await send("buy (10 TAC)", 4, b.call);
  const bal = await pub.readContract({ address: a.token, abi: erc20Abi, functionName: "balanceOf", args: [acct(4).address] });
  r = await reserves(a.mint);
  ts = (await pub.getBlock()).timestamp;
  const sq = quoteExactIn({ amountIn: sellAmount(bal, 100), reserveIn: r.token, reserveOut: r.tac, feeBps: r.feeBps, slippageBps: SLIPPAGE.defaultBps });
  const s = swapTx({ assetIn: tokenAssetId, assetOut: TAC_ASSET_ID, tokenIn: a.token, amountIn: sq.amountIn, quote: sq.amountOut, slippageBps: SLIPPAGE.defaultBps, deadline: ts + 600n, to: acct(4).address });
  await send(null, 4, approveCall(s.approval));
  await send("sell 100%", 4, s.call);

  // 3. A failed graduation and its retry. Local fork only: the AMM's code is replaced by a reverting stub for the
  //    graduating mint, then restored.
  const bL = await launch(null, "Gas Fork B", "GASB");
  await mintMany(bL.mint, 1049);
  const ammCode = await pub.getCode({ address: AMM });
  await test.setCode({ address: AMM, bytecode: "0x60006000fd" });
  await send(null, 3, approveCall({ token: TAC, spender: bL.mint, amount: PRICE + FEE }));
  await send("graduating mint while the AMM reverts", 3, mintTx(bL.mint, acct(3).address, PRICE, FEE).call, 3_000_000n);
  await test.setCode({ address: AMM, bytecode: ammCode! });
  const pending = await pub.readContract({ address: bL.mint, abi: tacForgeMintAbi, functionName: "graduationPending" });
  if (!pending) throw new Error("expected a pending graduation");
  await send("retryGraduation", 4, { to: bL.mint, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "retryGraduation" }) });

  // 4. A launch left to expire, then refunds (time fast-forwarded on the local fork).
  const c = await launch(null, "Gas Fork C", "GASC");
  for (const i of [1, 2]) { await send(null, i, approveCall({ token: TAC, spender: c.mint, amount: PRICE + FEE })); await send(null, i, mintTx(c.mint, acct(i).address, PRICE, FEE).call); }
  await test.increaseTime({ seconds: 7 * 86400 + 60 });
  await test.mine({ blocks: 1 });
  for (const [i, label] of [[1, "refund (the first, which opens refunds)"], [2, "refund (a later one)"]] as const) {
    const { approval, call } = refundTx(c.mint, c.token, parseEther("10000"));
    await send(null, i, approveCall(approval));
    await send(label, i, call);
  }
  writeFileSync(OUT, JSON.stringify({ rules: "today's mainnet rules (anvil fork of mainnet, foundry 1.5.1)", forkBlock: (await pub.getBlockNumber()).toString(), results }, null, 2) + "\n");
  console.log("written", OUT);
})().catch((e) => { console.error(e?.shortMessage ?? e); process.exit(1); });
