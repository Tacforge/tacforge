/**
 * TacForge public testnet demo on Sepolia: the full lifecycle, sent with the site's own transaction builders
 * (src/lib/tx.ts, src/lib/quote.ts). Sepolia only; refuses to run on any other chain. Tokens have no value.
 *
 *   NEXT_PUBLIC_TACFORGE_CHAIN_ID=11155111 npx tsx scripts/sepolia/lifecycle.ts <phase>
 *   phases: fund | create | mint | trade | refund | status
 *
 * Keys: the throwaway testnet wallets in ~/.tacforge-sepolia/wallets.json (never in the repo). This script never
 * prints a key. Every transaction is appended to docs/sepolia/lifecycle.json with its hash, gas used and status.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  createPublicClient, createWalletClient, http, parseAbi, parseEther, formatEther, erc20Abi, decodeEventLog, encodeFunctionData,
  type Address, type Hex, type TransactionReceipt,
} from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { approveCall, createTx, mintTx, refundTx, swapTx, TAC, TAC_ASSET_ID, AMM, type Call } from "../../src/lib/tx";
import { quoteExactIn, sellAmount, SLIPPAGE } from "../../src/lib/quote";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "../../src/lib/abis";
import { TACIT_SEPOLIA as SEPOLIA } from "../../src/lib/tacit-sepolia";

const TACIT_SEPOLIA = SEPOLIA!;

const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const FACTORY: Address = "0x7Fe502B49dE82C70f45c6A43D1b23FB7D351d955"; // r10 (clones); r9 was 0xdB7d…9a13
const SHORT_FACTORY: Address = "0x42980380e1FaCc8348E138Aa103e81B5C8079fF8"; // TESTNET ONLY: 30-minute window (r10)
const LOG = resolve(__dirname, "../../../docs/sepolia/r10/lifecycle.json"); // r9 run: docs/sepolia/lifecycle.json
const MINTS = 1050;

if (TAC !== TACIT_SEPOLIA.tac || AMM !== TACIT_SEPOLIA.publicAmm) throw new Error("Set NEXT_PUBLIC_TACFORGE_CHAIN_ID=11155111");

const pub = createPublicClient({ chain: sepolia, transport: http(RPC, { retryCount: 6, retryDelay: 1500 }), pollingInterval: 3000 });
const faucetAbi = parseAbi(["function faucet()", "function lastFaucet(address) view returns (uint256)"]);
const poolAbi = parseAbi(["function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)"]);
const tokenAbi = parseAbi(["function unlocked() view returns (bool)"]);

type Wallet = { role: string; account: PrivateKeyAccount };
const wallets: Wallet[] = (JSON.parse(readFileSync(resolve(homedir(), ".tacforge-sepolia/wallets.json"), "utf8")).wallets as { role: string; privateKey: Hex }[])
  .map((w) => ({ role: w.role, account: privateKeyToAccount(w.privateKey) }));
const W = (role: string) => wallets.find((w) => w.role === role)!;
const deployer = W("deployer"), trader = W("trader");
const minters = [1, 2, 3, 4, 5].map((i) => W(`minter-${i}`));

type Entry = { step: string; from: string; hash: Hex; status: string; gasUsed: string; block: string; note?: string };
type State = { launch?: { mint: Address; token: Address }; refundLaunch?: { mint: Address; token: Address }; txs: Entry[] };
const state: State = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { txs: [] };
const save = () => writeFileSync(LOG, JSON.stringify(state, null, 2) + "\n");

const fees = async () => {
  const f = await pub.estimateFeesPerGas();
  return { maxFeePerGas: f.maxFeePerGas * 3n + 1_000_000n, maxPriorityFeePerGas: f.maxPriorityFeePerGas * 2n + 1_000_000n };
};

function record(step: string, w: Wallet, r: TransactionReceipt, note?: string) {
  const e = { step, from: w.role, hash: r.transactionHash, status: r.status, gasUsed: r.gasUsed.toString(), block: r.blockNumber.toString(), note };
  state.txs.push(e);
  save();
  console.log(`${r.status === "success" ? "ok  " : "FAIL"} ${step.padEnd(28)} ${w.role.padEnd(10)} gas ${r.gasUsed.toString().padStart(9)}  ${r.transactionHash}`);
  if (r.status !== "success") throw new Error(`${step} reverted: ${r.transactionHash}`);
  return r;
}

/** Send one call and wait for it. `gas` overrides estimation (Sepolia's estimates are exact; graduation needs headroom). */
async function send(step: string, w: Wallet, c: Call & { value?: bigint }, gas?: bigint, note?: string) {
  const wc = createWalletClient({ account: w.account, chain: sepolia, transport: http(RPC, { retryCount: 6, retryDelay: 1500 }) });
  const g = gas ?? ((await pub.estimateGas({ account: w.account, to: c.to, data: c.data, value: c.value })) * 3n) / 2n;
  const hash = await wc.sendTransaction({ to: c.to, data: c.data, value: c.value, gas: g, ...(await fees()) });
  return record(step, w, await pub.waitForTransactionReceipt({ hash, timeout: 600_000 }), note);
}

const tacBal = (a: Address) => pub.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [a] });

async function fund() {
  for (const w of [...minters, trader]) {
    const bal = await pub.getBalance({ address: w.account.address });
    if (bal < parseEther("0.01")) await send(`fund ETH ${w.role}`, deployer, { to: w.account.address, data: "0x", value: parseEther("0.02") });
  }
  for (const w of [deployer, ...minters, trader]) {
    if ((await tacBal(w.account.address)) < parseEther("60")) {
      await send("tTAC faucet", w, { to: TAC, data: encodeFunctionData({ abi: faucetAbi, functionName: "faucet" }) });
    }
  }
}

async function newLaunch(factory: Address, p: { name: string; symbol: string; metadataURI: string }, step: string) {
  const fee = await pub.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "LAUNCH_FEE" });
  const { approval, call } = createTx(factory, fee, p);
  await send(`${step}: approve launch fee`, deployer, approveCall(approval));
  const r = await send(`${step}: createLaunch`, deployer, call);
  const n = await pub.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launchCount" });
  const mint = await pub.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [n - 1n] });
  const token = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "TOKEN" });
  console.log(`${step}: launch ${mint}, token ${token} (block ${r.blockNumber})`);
  return { mint, token };
}

async function create() {
  state.launch ??= await newLaunch(FACTORY, { name: "Testnet demo", symbol: "TDEMO", metadataURI: "" }, "demo launch");
  save();
  // TESTNET ONLY: the 30-minute factory, so refunds can be shown without waiting 7 days.
  state.refundLaunch ??= await newLaunch(SHORT_FACTORY, { name: "Refund demo (30-min testnet)", symbol: "RDEMO", metadataURI: "" }, "refund launch (30-min, testnet only)");
  save();
  const m = state.refundLaunch.mint;
  const [price, fee] = await Promise.all([
    pub.readContract({ address: m, abi: tacForgeMintAbi, functionName: "PRICE" }),
    pub.readContract({ address: m, abi: tacForgeMintAbi, functionName: "FEE" }),
  ]);
  for (const w of minters.slice(0, 3)) {
    const { approval, call } = mintTx(m, w.account.address, price, fee);
    await send("refund launch: approve", w, approveCall(approval));
    await send("refund launch: mint", w, call);
  }
}

/** The 1,050 mints: 1,049 pipelined across the five minters, then the graduating one on its own. */
async function mint() {
  const m = state.launch!.mint;
  const [price, fee] = await Promise.all([
    pub.readContract({ address: m, abi: tacForgeMintAbi, functionName: "PRICE" }),
    pub.readContract({ address: m, abi: tacForgeMintAbi, functionName: "FEE" }),
  ]);
  const minted = () => pub.readContract({ address: m, abi: tacForgeMintAbi, functionName: "minted" });
  // One approval per minter for its whole share (the site approves exactly PRICE + FEE before each mint; the call is the site's).
  for (const w of minters) {
    const a = await pub.readContract({ address: TAC, abi: erc20Abi, functionName: "allowance", args: [w.account.address, m] });
    if (a < (price + fee) * 211n) await send("demo: approve minter share", w, approveCall({ token: TAC, spender: m, amount: (price + fee) * 211n }), undefined, "one approval for 211 mints");
  }
  // Sepolia charges far more for new storage: a wallet's first mint used 508k gas on the refund launch. Only gas used is paid.
  const gas = 1_500_000n;
  let done = Number(await minted());
  console.log(`minted so far: ${done}`);
  const PER_ROUND = 8;
  while (done < MINTS - 1) {
    const f = await fees();
    const batch: Promise<void>[] = [];
    let queued = 0;
    for (const w of minters) {
      const wc = createWalletClient({ account: w.account, chain: sepolia, transport: http(RPC, { retryCount: 6, retryDelay: 1500 }) });
      // Never queue more than the wallet's remaining approval covers.
      const allowance = await pub.readContract({ address: TAC, abi: erc20Abi, functionName: "allowance", args: [w.account.address, m] });
      const n = Math.min(PER_ROUND, MINTS - 1 - done - queued, Number(allowance / (price + fee)));
      if (n <= 0) continue;
      let nonce = await pub.getTransactionCount({ address: w.account.address, blockTag: "pending" });
      for (let i = 0; i < n; i++) {
        const { call } = mintTx(m, w.account.address, price, fee);
        const p = wc.sendTransaction({ to: call.to, data: call.data, gas, nonce: nonce++, ...f })
          .then((hash) => pub.waitForTransactionReceipt({ hash, timeout: 600_000 }))
          .then((r) => { try { record("demo: mint", w, r); } catch (e) { console.log(String(e)); } });
        batch.push(p);
      }
      queued += n;
    }
    await Promise.all(batch);
    const before = done;
    // The public RPC's backends can lag a block or two: re-read before deciding a round made no progress.
    for (let tries = 0; tries < 10; tries++) {
      done = Number(await minted());
      if (done !== before) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    if (done === before) throw new Error("no progress this round; stopping");
    console.log(`minted: ${done} / ${MINTS}`);
  }
  if (done !== MINTS - 1) throw new Error(`expected ${MINTS - 1} minted before the last mint, got ${done}`);
  // The 1,050th mint graduates in the same transaction. r10: sent with exactly the node's gas estimate, as a wallet
  // would. GRADUATION_MIN_GAS (2.5M) makes any estimate that succeeds leave enough gas for the graduation.
  const last = minters[4];
  const { call } = mintTx(m, last.account.address, price, fee);
  const est = await pub.estimateGas({ account: last.account, to: call.to, data: call.data });
  const r = await send("demo: mint 1,050 (graduates)", last, call, est, `sent with the node's estimate, ${est} gas`);
  const events = r.logs.flatMap((l) => { try { return [decodeEventLog({ abi: tacForgeMintAbi, data: l.data, topics: l.topics })]; } catch { return []; } });
  console.log("events in the last mint:", events.map((e) => e.eventName).join(", "));
}

async function reserves(mint: Address) {
  const poolId = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "POOL_ID" });
  const p = await pub.readContract({ address: TACIT_SEPOLIA.pool, abi: poolAbi, functionName: "pools", args: [poolId] });
  const tacIsA = p[1].toLowerCase() === TAC_ASSET_ID.toLowerCase();
  const u = 10n ** 10n;
  return { tac: (tacIsA ? p[3] : p[4]) * u, token: (tacIsA ? p[4] : p[3]) * u, feeBps: p[5], shares: p[6] };
}

async function trade() {
  const { mint, token } = state.launch!;
  const tokenAssetId = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" });
  const to = trader.account.address;
  // Buy 10 tTAC of the token, the way TradePanel builds it.
  let r = await reserves(mint);
  let block = await pub.getBlock();
  const buy = quoteExactIn({ amountIn: parseEther("10"), reserveIn: r.tac, reserveOut: r.token, feeBps: r.feeBps, slippageBps: SLIPPAGE.defaultBps });
  const onchain = await pub.readContract({ address: AMM, abi: parseAbi(["function quoteSwap(bytes32,bytes32,uint32,uint256) view returns (uint256)"]), functionName: "quoteSwap", args: [TAC_ASSET_ID, tokenAssetId, 30, buy.amountIn] });
  console.log(`buy quote: site ${formatEther(buy.amountOut)} tokens, Tacit quoteSwap ${formatEther(onchain)}`);
  const b = swapTx({ assetIn: TAC_ASSET_ID, assetOut: tokenAssetId, tokenIn: TAC, amountIn: buy.amountIn, quote: buy.amountOut, slippageBps: SLIPPAGE.defaultBps, deadline: block.timestamp + 600n, to });
  await send("trade: approve tTAC", trader, approveCall(b.approval));
  await send("trade: buy 10 tTAC", trader, b.call, undefined, `quote ${buy.amountOut}, min ${b.minOut}`);
  const got = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [to] });
  console.log(`bought ${formatEther(got)} tokens`);
  // Sell 100%, through the same builder and the 100% preset.
  r = await reserves(mint);
  block = await pub.getBlock();
  const amt = sellAmount(got, 100);
  const sell = quoteExactIn({ amountIn: amt, reserveIn: r.token, reserveOut: r.tac, feeBps: r.feeBps, slippageBps: SLIPPAGE.defaultBps });
  const s = swapTx({ assetIn: tokenAssetId, assetOut: TAC_ASSET_ID, tokenIn: token, amountIn: sell.amountIn, quote: sell.amountOut, slippageBps: SLIPPAGE.defaultBps, deadline: block.timestamp + 600n, to });
  await send("trade: approve token", trader, approveCall(s.approval));
  await send("trade: sell 100%", trader, s.call, undefined, `quote ${sell.amountOut}, min ${s.minOut}`);
  const left = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [to] });
  console.log(`token balance after selling 100%: ${formatEther(left)}`);
}

async function refund() {
  const { mint, token } = state.refundLaunch!;
  const deadline = await pub.readContract({ address: mint, abi: tacForgeMintAbi, functionName: "DEADLINE" });
  const now = (await pub.getBlock()).timestamp;
  if (now <= deadline) throw new Error(`refund window opens after ${new Date(Number(deadline) * 1000).toISOString()} (${deadline - now}s from now)`);
  for (const w of minters.slice(0, 3)) {
    const bal = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [w.account.address] });
    if (bal === 0n) continue;
    const before = await tacBal(w.account.address);
    const { approval, call } = refundTx(mint, token, bal);
    await send("refund launch: approve tokens", w, approveCall(approval));
    await send("refund launch: refund", w, call);
    console.log(`${w.role}: refunded ${formatEther(bal)} tokens for ${formatEther((await tacBal(w.account.address)) - before)} tTAC`);
  }
}

async function status() {
  for (const [label, l] of [["demo", state.launch], ["refund (30-min)", state.refundLaunch]] as const) {
    if (!l) continue;
    const rd = (fn: string) => pub.readContract({ address: l.mint, abi: tacForgeMintAbi, functionName: fn as never });
    const [minted, graduated, refunding, lpShares, deadline] = await Promise.all([rd("minted"), rd("graduated"), rd("refunding"), rd("lpShares"), rd("DEADLINE")]);
    const unlocked = await pub.readContract({ address: l.token, abi: tokenAbi, functionName: "unlocked" });
    console.log(`${label}: mint ${l.mint} minted ${minted} graduated ${graduated} refunding ${refunding} lpShares ${lpShares} unlocked ${unlocked} deadline ${new Date(Number(deadline) * 1000).toISOString()}`);
    if (graduated) { const r = await reserves(l.mint); console.log(`  pool: ${formatEther(r.tac)} tTAC / ${formatEther(r.token)} tokens, ${r.shares} shares`); }
  }
  for (const w of [deployer, ...minters, trader]) {
    console.log(`${w.role.padEnd(10)} ${w.account.address} ${formatEther(await pub.getBalance({ address: w.account.address }))} ETH ${formatEther(await tacBal(w.account.address))} tTAC`);
  }
}

const phases: Record<string, () => Promise<void>> = { fund, create, mint, trade, refund, status };
const phase = process.argv[2];
if (!phases[phase]) throw new Error(`phase: ${Object.keys(phases).join(" | ")}`);
(async () => {
  const chain = await pub.getChainId();
  if (chain !== 11155111) throw new Error(`refusing chain ${chain}: Sepolia only`);
  await phases[phase]();
})().catch((e) => { console.error(String(e?.shortMessage ?? e?.message ?? e)); process.exit(1); });
