/**
 * Runs against the local fork from `pnpm dev:chain` (real Tacit contracts at mainnet block 26,560,000, plus seeded
 * TacForge launches). Skipped if it isn't running. Every state change is undone with an anvil snapshot.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createTestClient, decodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, http, keccak256, parseAbi, parseAbiItem, publicActions, toHex, walletActions, type Address, type Hex,
} from "viem";
import { teamFor } from "@/lib/team";
const TACIT_TAC = "0xA1313eb9f3A445606D9583bcAc3ebeB56a858279" as const;
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "@/lib/abis";
import { POOL_LOCKED, translateError } from "@/lib/errors";
import { isReservedName, isReservedSymbol } from "@/lib/lookalike";
import { classifyOwner } from "@/lib/owner";
import { escrowCall, mintRecipe, ROUTER } from "@/lib/private";
import { align, quoteExactIn, sellAmount, UNIT_SCALE } from "@/lib/quote";
import { AMM, ammAbi, approveCall, mintTx, POOL_FEE_BPS, refundTx, swapTx, TAC, TAC_ASSET_ID } from "@/lib/tx";

const RPC = process.env.TACFORGE_FORK_RPC ?? "http://127.0.0.1:8545";
const c = createTestClient({ mode: "anvil", transport: http(RPC) }).extend(publicActions).extend(walletActions);
const up = await c.getChainId().then((id) => id === 31337, () => false);
const env = up ? Object.fromEntries(readFileSync(join(__dirname, "../.env.local"), "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => l.split("=") as [string, string])) : {};
const acct = (label: string, i = 0) => getAddress(`0x${keccak256(toHex(`tacforge-dev:${label}:${i}`)).slice(26)}`);
const routerAbi = parseAbi([
  "struct ExitCall { address target; uint256 value; address token; uint256 amount; bool push; bytes data; }",
  "struct ExitRecipe { bytes32 exitedAsset; address feeAsset; address finalRecipient; uint64 deadline; uint256 nonce; ExitCall[] calls; address[] sweepTokens; uint256[] minOuts; }",
  "function escrowAddressFor(ExitRecipe recipe) view returns (address)",
]);
const poolAbi = parseAbi(["function wrap(bytes32 assetId, uint256 amount, bytes32 commit) payable"]);
const poolsAbi = parseAbi(["function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)"]);

async function send(from: Address, call: { to: Address; data: Hex }) {
  const hash = await c.sendTransaction({ account: from, to: call.to, data: call.data, chain: null });
  const r = await c.waitForTransactionReceipt({ hash });
  expect(r.status).toBe("success");
}

describe.skipIf(!up)("against the local mainnet fork", () => {
  const launches: Record<string, Address> = {};
  let snap: Hex;
  beforeAll(async () => {
    const factory = env.TACFORGE_FACTORY as Address;
    const n = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launchCount" });
    for (let i = 0n; i < n; i++) {
      const m = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [i] });
      const t = await c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN" });
      launches[await c.readContract({ address: t, abi: erc20Abi, functionName: "symbol" })] = m;
    }
  });
  beforeEach(async () => { snap = await c.snapshot(); });
  afterEach(async () => { await c.revert({ id: snap }); });

  it("the site's reserved-name rule gives the same answer as the deployed factory, input by input", async () => {
    const factory = env.TACFORGE_FACTORY as Address;
    const names = ["Tacit Token", "TACIT TOKEN", "tacit token ", "Tacit Tokens", "TacForge", "my tacforge", "Tac Forge", "Tасforge", "OFFICIAL", "unofficial", "0fficial", "ОFFICIAL", "Lantern Moth", "TACİT TOKEN", "\u212Aelvin official", ""];
    for (const n of names) expect(isReservedName(n), JSON.stringify(n)).toBe(await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "isReservedName", args: [n] }));
    for (const t of ["TAC", "tac", "Tac", "TACO", "T4C", "ТАС", "TAC ", "tAc"]) expect(isReservedSymbol(t), t).toBe(await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "isReservedSymbol", args: [t] }));
  });

  it("src/lib/team.ts lists the dev chain's real test launch and bot wallet, and the bot's sweep reached the Treasury", async () => {
    const team = teamFor(31337);
    expect(team.testLaunches).toEqual([launches["RFTEST"]]);
    expect(team.botWallets).toEqual([acct("relayer-bot")]);
    const logs = await c.getLogs({ address: TACIT_TAC, event: parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 amount)"),
      args: { from: team.botWallets[0], to: env.TACFORGE_TREASURY as Address }, fromBlock: BigInt(env.TACFORGE_FROM_BLOCK!) });
    expect(logs.length).toBeGreaterThan(0);
  });

  it("the Treasury is owned by a real 2-of-3 Safe, read the same way the site reads it", async () => {
    const owner = await c.readContract({ address: env.TACFORGE_TREASURY as Address, abi: parseAbi(["function owner() view returns (address)"]), functionName: "owner" });
    const safe = parseAbi(["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])", "function VERSION() view returns (string)"]);
    const [threshold, owners, version, code] = await Promise.all([
      c.readContract({ address: owner, abi: safe, functionName: "getThreshold" }), c.readContract({ address: owner, abi: safe, functionName: "getOwners" }),
      c.readContract({ address: owner, abi: safe, functionName: "VERSION" }), c.getCode({ address: owner }),
    ]);
    const info = classifyOwner({ address: owner, hasCode: !!code && code !== "0x", threshold, owners: [...owners], version });
    expect(info).toMatchObject({ kind: "safe", threshold: 2, ok: true, version: "1.4.1" });
    expect(owners).toHaveLength(3);
  });

  it("the vendored Tacit library encodes recipes exactly as the deployed router decodes them", async () => {
    const recipe = mintRecipe({ mint: launches.MOTH!, to: acct("minter", 1), price: 10n * 10n ** 18n, fee: 10n ** 17n, activator: env.TACFORGE_ACTIVATOR as Address, tip: 15n * 10n ** 17n, deadline: 2_000_000_000n, nonce: 7n });
    const viaLib = await c.call({ ...escrowCall(31337, recipe) });
    const [libEscrow] = decodeAbiParameters([{ type: "address" }], viaLib.data!);
    const viaViem = await c.readContract({ address: ROUTER, abi: routerAbi, functionName: "escrowAddressFor", args: [recipe as any] });
    expect(libEscrow).toBe(viaViem);
    expect(libEscrow).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  it("mintTx mints exactly 10,000 tokens for price + fee", async () => {
    const who = acct("fresh-minter");
    await c.setBalance({ address: who, value: 10n ** 18n });
    await send("0x000000000Ed1eabD231Be41d93b719056F7febFC", { to: TAC, data: encodeFunctionData({ abi: parseAbi(["function mint(address,uint256)"]), functionName: "mint", args: [who, 100n * 10n ** 18n] }) });
    const m = launches.MOTH!;
    const [price, fee, token] = await Promise.all(["PRICE", "FEE", "TOKEN"].map((f) => c.readContract({ address: m, abi: tacForgeMintAbi, functionName: f as any }))) as [bigint, bigint, Address];
    const tx = mintTx(m, who, price, fee);
    await send(who, approveCall(tx.approval));
    await send(who, tx.call);
    expect(await c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] })).toBe(10_000n * 10n ** 18n);
    expect(await c.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [who] })).toBe(100n * 10n ** 18n - price - fee);
  });

  it("refundTx returns the full price on the failed launch", async () => {
    const m = launches.LNTN!;
    const who = acct("minter", 5); // minted LNTN during seeding and hasn't refunded
    const token = await c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN" });
    const bal = await c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    expect(bal).toBe(10_000n * 10n ** 18n);
    const before = await c.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    const tx = refundTx(m, token, bal);
    await send(who, approveCall(tx.approval));
    await send(who, tx.call);
    const after = await c.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    expect(after - before).toBe(tx.tacOut(25n * 10n ** 16n, 25n * 10n ** 14n));
    expect(after - before).toBe(2525n * 10n ** 14n); // the full 0.2525 TAC
  });

  it("swapTx buys a graduated token through Tacit's AMM", async () => {
    const m = launches.KTTL!;
    const [tokenId, token] = await Promise.all([c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" }), c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN" })]);
    const who = acct("trader");
    const quote = await c.readContract({ address: "0x00000000E36C7EC997CC59DCda9E03673B448119", abi: ammAbi, functionName: "quoteSwap", args: [TAC_ASSET_ID, tokenId, POOL_FEE_BPS, 10n ** 18n] });
    const before = await c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    const tx = swapTx({ assetIn: TAC_ASSET_ID, assetOut: tokenId, tokenIn: TAC, amountIn: 10n ** 18n, quote, slippageBps: 100, deadline: (await c.getBlock()).timestamp + 600n, to: who });
    await send(who, approveCall(tx.approval));
    await send(who, tx.call);
    const got = (await c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] })) - before;
    expect(got).toBeGreaterThanOrEqual(tx.minOut);
  });

  /** Part 3: the trade panel's maths and transactions against Tacit's real AMM on a graduated test launch. */
  async function poolOf(m: Address) {
    const [tokenId, token, poolId] = await Promise.all([
      c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" }),
      c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN" }),
      c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "POOL_ID" }),
    ]);
    const p = await c.readContract({ address: "0x000000000Ed1eabD231Be41d93b719056F7febFC", abi: poolsAbi, functionName: "pools", args: [poolId] });
    const tacIsA = p[1].toLowerCase() === TAC_ASSET_ID;
    return { tokenId, token, tac: (tacIsA ? p[3] : p[4]) * UNIT_SCALE, tok: (tacIsA ? p[4] : p[3]) * UNIT_SCALE, feeBps: p[5] };
  }

  it("the site's quote maths equals Tacit's on-chain quoteSwap to the wei, both directions, many sizes", async () => {
    const P = await poolOf(launches.KTTL!);
    for (const amt of [1n, 7n * 10n ** 15n, 10n ** 18n, 5n * 10n ** 18n, 33n * 10n ** 18n + 12_345n * UNIT_SCALE, 150n * 10n ** 18n]) {
      const onchain = await c.readContract({ address: AMM, abi: ammAbi, functionName: "quoteSwap", args: [TAC_ASSET_ID, P.tokenId, POOL_FEE_BPS, align(amt).amount] }).catch(() => null);
      let mine: bigint | null = null;
      try { mine = quoteExactIn({ amountIn: amt, reserveIn: P.tac, reserveOut: P.tok, feeBps: P.feeBps, slippageBps: 200 }).amountOut; } catch { mine = null; }
      expect(mine, `buy ${amt}`).toBe(onchain);
    }
    for (const amt of [10n ** 18n, 10_000n * 10n ** 18n, 123_456n * 10n ** 18n + 7n * UNIT_SCALE, 2_000_000n * 10n ** 18n]) {
      const onchain = await c.readContract({ address: AMM, abi: ammAbi, functionName: "quoteSwap", args: [P.tokenId, TAC_ASSET_ID, POOL_FEE_BPS, amt] });
      expect(quoteExactIn({ amountIn: amt, reserveIn: P.tok, reserveOut: P.tac, feeBps: P.feeBps, slippageBps: 200 }).amountOut, `sell ${amt}`).toBe(onchain);
    }
  });

  it("buys then sells through the trade panel's transaction code: exact approvals, minOut, deadline, 100% sold", async () => {
    const who = acct("trader", 9);
    await c.setBalance({ address: who, value: 10n ** 18n });
    await send(acct("trader"), { to: TAC, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [who, 20n * 10n ** 18n] }) });
    let P = await poolOf(launches.KTTL!);
    // Buy 5 TAC of the token: approve exactly 5 TAC, then swapPublic with minOut at 2% slippage.
    const buy = quoteExactIn({ amountIn: 5n * 10n ** 18n, reserveIn: P.tac, reserveOut: P.tok, feeBps: P.feeBps, slippageBps: 200 });
    const deadline = (await c.getBlock()).timestamp + 600n;
    const b = swapTx({ assetIn: TAC_ASSET_ID, assetOut: P.tokenId, tokenIn: TAC, amountIn: buy.amountIn, quote: buy.amountOut, slippageBps: 200, deadline, to: who });
    expect(b.approval).toEqual({ token: TAC, spender: AMM, amount: 5n * 10n ** 18n });
    expect(b.minOut).toBe(buy.minOut);
    await send(who, approveCall(b.approval));
    await send(who, b.call);
    const held = await c.readContract({ address: P.token, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    expect(held).toBe(buy.amountOut); // exactly the quote: nothing traded in between
    expect(await c.readContract({ address: TAC, abi: erc20Abi, functionName: "allowance", args: [who, AMM] })).toBe(0n); // exact approval, used up
    // Sell 100%: exactly the balance, leaving no dust.
    P = await poolOf(launches.KTTL!);
    const amt = sellAmount(held, 100);
    expect(amt).toBe(held);
    const sell = quoteExactIn({ amountIn: amt, reserveIn: P.tok, reserveOut: P.tac, feeBps: P.feeBps, slippageBps: 200 });
    const tacBefore = await c.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    const s = swapTx({ assetIn: P.tokenId, assetOut: TAC_ASSET_ID, tokenIn: P.token, amountIn: sell.amountIn, quote: sell.amountOut, slippageBps: 200, deadline: (await c.getBlock()).timestamp + 600n, to: who });
    await send(who, approveCall(s.approval));
    await send(who, s.call);
    expect(await c.readContract({ address: P.token, abi: erc20Abi, functionName: "balanceOf", args: [who] })).toBe(0n);
    expect((await c.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [who] })) - tacBefore).toBe(sell.amountOut);
  });

  it("a swap whose price moved past minOut, or whose deadline passed, reverts on-chain", async () => {
    const who = acct("trader", 10);
    await c.setBalance({ address: who, value: 10n ** 18n });
    await send(acct("trader"), { to: TAC, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [who, 20n * 10n ** 18n] }) });
    const P = await poolOf(launches.KTTL!);
    const q = quoteExactIn({ amountIn: 10n ** 18n, reserveIn: P.tac, reserveOut: P.tok, feeBps: P.feeBps, slippageBps: 0 });
    const greedy = swapTx({ assetIn: TAC_ASSET_ID, assetOut: P.tokenId, tokenIn: TAC, amountIn: q.amountIn, quote: q.amountOut + UNIT_SCALE, slippageBps: 0, deadline: (await c.getBlock()).timestamp + 600n, to: who });
    await send(who, approveCall(greedy.approval));
    await expect(c.call({ account: who, to: greedy.call.to, data: greedy.call.data })).rejects.toThrow();
    const late = swapTx({ assetIn: TAC_ASSET_ID, assetOut: P.tokenId, tokenIn: TAC, amountIn: q.amountIn, quote: q.amountOut, slippageBps: 200, deadline: (await c.getBlock()).timestamp - 1n, to: who });
    await expect(c.call({ account: who, to: late.call.to, data: late.call.data })).rejects.toThrow();
  });

  it("Tacit's pool rejects an ungraduated token, and the site says why", async () => {
    const m = launches.MOTH!;
    const [tokenId, token] = await Promise.all([c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" }), c.readContract({ address: m, abi: tacForgeMintAbi, functionName: "TOKEN" })]);
    const who = acct("minter", 3);
    await send(who, { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: ["0x000000000Ed1eabD231Be41d93b719056F7febFC", 10_000n * 10n ** 18n] }) });
    const err = await c.simulateContract({ account: who, address: "0x000000000Ed1eabD231Be41d93b719056F7febFC", abi: [...poolAbi, ...parseAbi(["error TransferFromFailed()"])], functionName: "wrap", args: [tokenId, 10_000n * 10n ** 18n, `0x${"01".padStart(64, "0")}`] }).then(() => null, (e) => e);
    expect(err).not.toBeNull();
    expect(translateError(err, "pool")).toBe(POOL_LOCKED);
  });
});
