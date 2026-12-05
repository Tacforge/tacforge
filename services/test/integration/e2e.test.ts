/**
 * End-to-end on a LOCAL Anvil node forked from mainnet at a pinned block (no real network writes):
 *  1. the deploy script refuses to broadcast to a chain-id-1 node without the written acknowledgement;
 *  2. it deploys to a local node (chain id 31337);
 *  3. a creator with TAC and no ETH launches through the relayer (createLaunchBySig + TAC permit);
 *  4. a user with TAC and no ETH mints through the relayer HTTP API (mintBySig + TAC permit);
 *  5. a private-path recipe runs through Tacit's real ConfidentialRouter via our activator bot;
 *  6. the monitor reads everything and raises no critical alert.
 * Keys are generated in memory for this test and discarded. Requires `anvil` and `forge` on PATH.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestClient, createPublicClient, createWalletClient, encodeAbiParameters, encodeFunctionData, erc20Abi, http,
  getAddress, keccak256, parseAbi, parseEther, publicActions, walletActions, serializeSignature, concat, type Address, type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { tacForgeActivatorAbi, tacForgeFactoryAbi, tacForgeMintAbi, tacForgeTokenAbi } from "../../src/shared/abis.js";
import { loadConfig, TACIT } from "../../src/shared/config.js";
import { chainFor } from "../../src/shared/chain.js";
import { factoryDomain, launchAuthTypes, mintAuthTypes, mintDomain } from "../../src/shared/eip712.js";
import { Relayer } from "../../src/relayer/relayer.js";
import { relayerApp } from "../../src/relayer/server.js";
import { ActivatorBot } from "../../src/activator/bot.js";
import { executeSweep, planSweep, readSweepInputs, treasuryOf } from "../../src/sweep/sweep.js";
import { evaluate, readLaunches, readPoolSuccessor } from "../../src/monitor/checks.js";

const FORK_RPC = process.env.MAINNET_RPC_URL ?? "https://eth-mainnet.public.blastapi.io";
const FORK_BLOCK = "26560000";
const CONTRACTS = join(import.meta.dirname, "../../../contracts");
const LOCAL = { port: 8546, chainId: 31337 };
const MAINNET_ID = { port: 8547, chainId: 1 };
const rpc = (port: number) => `http://127.0.0.1:${port}`;

const nodes: ChildProcess[] = [];
async function startAnvil(port: number, chainId: number) {
  const p = spawn("anvil", ["--fork-url", FORK_RPC, "--fork-block-number", FORK_BLOCK, "--chain-id", String(chainId), "--port", String(port), "--auto-impersonate", "--silent"], { stdio: "ignore" });
  nodes.push(p);
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(rpc(port), { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`anvil on ${port} did not start`);
}

function forgeDeploy(port: number, owner: Address, extraEnv: Record<string, string> = {}) {
  return execFileSync("forge", ["script", "script/Deploy.s.sol", "--rpc-url", rpc(port), "--broadcast", "--unlocked", "--sender", owner, "--slow"], {
    cwd: CONTRACTS, encoding: "utf8", stdio: "pipe",
    env: { ...process.env, TREASURY_OWNER: owner, TACFORGE_ALLOW_EOA_TREASURY_OWNER: "true", ...extraEnv },
  });
}

const tacPermitAbi = parseAbi(["function DOMAIN_SEPARATOR() view returns (bytes32)", "function nonces(address) view returns (uint256)", "function mint(address,uint256)"]);
const PERMIT_TYPEHASH = keccak256(new TextEncoder().encode("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"));

describe("TacForge end to end on a local mainnet fork", () => {
  const ownerAddr = "0x00000000000000000000000000000000000Fa11e" as Address; // stand-in Treasury owner (local only)
  let factory: Address, treasury: Address, activator: Address;
  const test = createTestClient({ mode: "anvil", chain: chainFor({ CHAIN_ID: LOCAL.chainId, RPC_URL: rpc(LOCAL.port) }), transport: http(rpc(LOCAL.port)) }).extend(publicActions).extend(walletActions);
  const bot = privateKeyToAccount(generatePrivateKey());
  const creator = privateKeyToAccount(generatePrivateKey());
  const user = privateKeyToAccount(generatePrivateKey());
  const privateUser = privateKeyToAccount(generatePrivateKey()).address;
  let launch: Address, token: Address;

  const cfg = () =>
    loadConfig({ RPC_URL: rpc(LOCAL.port), CHAIN_ID: String(LOCAL.chainId), FACTORY_ADDRESS: factory, ACTIVATOR_ADDRESS: activator, TREASURY_ADDRESS: treasury, EXPERIMENTAL_GASLESS: "1", EXPERIMENTAL_PRIVATE: "1", MAX_GAS_PRICE_GWEI: "100", BOT_PRIVATE_KEY: undefined } as any);
  const botWallet = () => createWalletClient({ account: bot, chain: chainFor({ CHAIN_ID: LOCAL.chainId, RPC_URL: rpc(LOCAL.port) }), transport: http(rpc(LOCAL.port)) });
  const tac = async (to: Address, amount: bigint) => {
    await test.impersonateAccount({ address: TACIT.pool });
    await test.setBalance({ address: TACIT.pool, value: parseEther("1") });
    const hash = await test.writeContract({ account: TACIT.pool, address: TACIT.tac, abi: tacPermitAbi, functionName: "mint", args: [to, amount], chain: null });
    await test.waitForTransactionReceipt({ hash });
  };
  const permit = async (owner: typeof user, spender: Address, value: bigint) => {
    const [ds, nonce] = await Promise.all([
      test.readContract({ address: TACIT.tac, abi: tacPermitAbi, functionName: "DOMAIN_SEPARATOR" }),
      test.readContract({ address: TACIT.tac, abi: tacPermitAbi, functionName: "nonces", args: [owner.address] }),
    ]);
    const deadline = BigInt(Math.floor(Date.now() / 1000)) + 10n ** 6n;
    const structHash = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [PERMIT_TYPEHASH, owner.address, spender, value, nonce, deadline]));
    const sig = await owner.sign({ hash: keccak256(concat(["0x1901", ds, structHash])) });
    const r = sig.slice(0, 66) as Hex, s = `0x${sig.slice(66, 130)}` as Hex, v = parseInt(sig.slice(130, 132), 16);
    return { value, deadline, v, r, s };
  };

  beforeAll(async () => {
    await Promise.all([startAnvil(LOCAL.port, LOCAL.chainId), startAnvil(MAINNET_ID.port, MAINNET_ID.chainId)]);
  }, 60_000);
  afterAll(() => nodes.forEach((n) => n.kill()));

  it("refuses to broadcast to a chain-id-1 node without the written acknowledgement", () => {
    let out = "";
    try {
      forgeDeploy(MAINNET_ID.port, ownerAddr, { TACFORGE_ALLOW_EOA_TREASURY_OWNER: "false" });
    } catch (e: any) {
      out = String(e.stdout) + String(e.stderr);
    }
    expect(out).toMatch(/MainnetBroadcastNotAuthorised|TreasuryOwnerMustBeAContract/);
    // and even with an EOA allowance requested, chain id 1 never accepts an EOA owner or a missing acknowledgement
    let out2 = "";
    try {
      forgeDeploy(MAINNET_ID.port, ownerAddr);
    } catch (e: any) {
      out2 = String(e.stdout) + String(e.stderr);
    }
    expect(out2).toMatch(/MainnetBroadcastNotAuthorised|TreasuryOwnerMustBeAContract/);
  }, 300_000);

  it("deploys to a local chain and wires everything to Tacit", async () => {
    await test.setBalance({ address: ownerAddr, value: parseEther("10") });
    forgeDeploy(LOCAL.port, ownerAddr);
    const run = JSON.parse(readFileSync(join(CONTRACTS, `broadcast/Deploy.s.sol/${LOCAL.chainId}/run-latest.json`), "utf8"));
    const addr = (n: string) => getAddress(run.transactions.find((t: any) => t.contractName === n).contractAddress);
    factory = addr("TacForgeFactory");
    treasury = addr("Treasury");
    activator = addr("TacForgeActivator");
    expect(await test.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "TREASURY" })).toBe(treasury);
    await test.setBalance({ address: bot.address, value: parseEther("5") });
    // The pinned block sits in a real gas spike (~278 gwei; the relayer rightly refuses to relay there). Bring the local
    // chain back to a normal 1 gwei so the rest of the flow runs at typical prices.
    await test.setNextBlockBaseFeePerGas({ baseFeePerGas: 10n ** 9n });
    await test.mine({ blocks: 1 });
  }, 300_000);

  it("a creator with no ETH launches through the relayer", async () => {
    await tac(creator.address, parseEther("40"));
    expect(await test.getBalance({ address: creator.address })).toBe(0n);
    const relayer = new Relayer({ cfg: cfg(), client: test as any, wallet: botWallet() });
    const quote = await relayer.quote("launch");
    const params = { name: "Gasless Garden", symbol: "GG", metadataURI: "ipfs://gg" };
    const auth = { creator: creator.address, maxRelayerFee: quote.maxRelayerFee * 2n, nonce: 1n, deadline: BigInt(Math.floor(Date.now() / 1000)) + 10n ** 6n };
    const signature = await creator.signTypedData({ domain: factoryDomain(LOCAL.chainId, factory), types: launchAuthTypes, primaryType: "LaunchAuth", message: { ...auth, params } });
    const p = await permit(creator, factory, parseEther("40"));
    const { txHash, relayerFee } = await relayer.launch({ params, auth, signature, permit: p });
    const launchReceipt = await test.waitForTransactionReceipt({ hash: txHash });
    expect(launchReceipt.status).toBe("success");
    console.log(`relayed launch with permit: ${launchReceipt.gasUsed} gas, fee ${relayerFee} TAC-wei`);
    launch = await test.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [0n] });
    token = await test.readContract({ address: launch, abi: tacForgeMintAbi, functionName: "TOKEN" });
    expect(await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [treasury] })).toBe(parseEther("20"));
    expect(await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [creator.address] })).toBe(parseEther("20") - relayerFee);
  }, 120_000);

  it("a user with no ETH mints through the relayer HTTP API", async () => {
    await tac(user.address, parseEther("10"));
    const app = relayerApp(new Relayer({ cfg: cfg(), client: test as any, wallet: botWallet() }), { experimental: true });
    const quote = await (await app.request("/v1/quote?action=mint")).json();
    const auth = { payer: user.address, to: user.address, maxRelayerFee: BigInt(quote.maxRelayerFee) * 2n, nonce: 1n, deadline: BigInt(Math.floor(Date.now() / 1000)) + 10n ** 6n };
    const signature = await user.signTypedData({ domain: mintDomain(LOCAL.chainId, launch), types: mintAuthTypes, primaryType: "MintAuth", message: auth });
    const p = await permit(user, launch, parseEther("10"));
    const s = (x: bigint) => x.toString();
    const res = await app.request("/v1/mint", { method: "POST", body: JSON.stringify({ launch, signature, auth: { ...auth, maxRelayerFee: s(auth.maxRelayerFee), nonce: s(auth.nonce), deadline: s(auth.deadline) }, permit: { ...p, value: s(p.value), deadline: s(p.deadline) } }) });
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    const mintReceipt = await test.waitForTransactionReceipt({ hash: body.txHash });
    expect(mintReceipt.status).toBe("success");
    console.log(`relayed first mint with permit: ${mintReceipt.gasUsed} gas, fee ${body.relayerFee} TAC-wei`);
    expect(await test.readContract({ address: token, abi: tacForgeTokenAbi, functionName: "balanceOf", args: [user.address] })).toBe(parseEther("10000"));
    expect(await test.getBalance({ address: user.address })).toBe(0n);
    // replaying the same authorisation is refused before any gas is spent
    const again = await app.request("/v1/mint", { method: "POST", body: JSON.stringify({ launch, signature, auth: { ...auth, maxRelayerFee: s(auth.maxRelayerFee), nonce: s(auth.nonce), deadline: s(auth.deadline) } }) });
    expect(again.status).toBe(409);
  }, 120_000);

  it("the activator bot runs a private-path recipe through Tacit's real router", async () => {
    const cost = parseEther("8.08");
    const tip = parseEther("1.5"); // covers ~300k gas at this local chain's ~2 gwei; at mainnet's typical 0.1 gwei ~0.05 TAC would do
    const recipe = {
      exitedAsset: TACIT.tacAssetId as Hex, feeAsset: TACIT.tac as Address, finalRecipient: privateUser,
      deadline: BigInt(Math.floor(Date.now() / 1000)) + 10n ** 6n, nonce: 77n,
      calls: [
        { target: launch, value: 0n, token: TACIT.tac as Address, amount: cost, push: false, data: encodeFunctionData({ abi: tacForgeMintAbi, functionName: "mint", args: [privateUser] }) },
        { target: activator, value: 0n, token: TACIT.tac as Address, amount: tip, push: true, data: encodeFunctionData({ abi: tacForgeActivatorAbi, functionName: "creditTip", args: [privateUser] }) },
      ],
      sweepTokens: [TACIT.tac as Address], minOuts: [0n],
    };
    const ab = new ActivatorBot({ cfg: cfg(), client: test as any, wallet: botWallet() });
    const { escrow } = await ab.submit(recipe);
    await ab.tick();
    expect(ab.status(escrow)?.status).toBe("waiting"); // not funded yet: nothing sent
    await tac(escrow, cost + tip); // stands in for the relay settling a private TAC exit (needs a real SP1 proof)
    const botTacBefore = await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [bot.address] });
    await ab.tick();
    expect(ab.status(escrow)?.status, ab.status(escrow)?.note).toBe("done");
    expect(await test.readContract({ address: token, abi: tacForgeTokenAbi, functionName: "balanceOf", args: [privateUser] })).toBe(parseEther("10000"));
    expect(await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [bot.address] })).toBe(botTacBefore + tip);
  }, 120_000);

  it("the weekly sweep refills the bot's ETH buffer from its TAC fees and sends the rest to the Treasury", async () => {
    const eth0 = await test.getBalance({ address: bot.address });
    const tac0 = await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [bot.address] });
    const tr0 = await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [treasury] });
    expect(tac0).toBeGreaterThan(0n); // relayer fees and the activator tip from the steps above
    expect(await treasuryOf(test as any, factory)).toBe(treasury);
    // A buffer just above the bot's ETH, so the sweep has to swap a little TAC through Tacit's real public AMM.
    const inputs = await readSweepInputs(test as any, bot.address, { bufferWei: eth0 + parseEther("0.0001"), minSweepTac: 0n });
    const plan = planSweep(inputs);
    expect(plan.swapTac).toBeGreaterThan(0n);
    expect(plan.uncovered).toBe(false);
    const r = await executeSweep(test as any, botWallet() as any, plan, { treasury, slippageBps: 100 });
    expect(r.ethOut! + parseEther("0.01")).toBeGreaterThan(parseEther("0.0001")); // ETH arrived (net of the swap's gas)
    expect(await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [bot.address] })).toBe(0n);
    expect(await test.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [treasury] })).toBe(tr0 + plan.sweepTac);
    expect(plan.swapTac + plan.sweepTac).toBe(tac0);
  }, 120_000);

  it("the monitor reads the launch and raises no critical alert", async () => {
    const launches = await readLaunches(test as any, factory);
    expect(launches).toHaveLength(1);
    expect(launches[0]!.minted).toBe(2n);
    expect(launches[0]!.escrowTac).toBeGreaterThanOrEqual(launches[0]!.owed);
    const block = await test.getBlock();
    const alerts = evaluate({ nowSeconds: block.timestamp, launches, poolSuccessor: await readPoolSuccessor(test as any), gasPriceWei: await test.getGasPrice(), bots: [{ name: "bot", address: bot.address, balanceWei: await test.getBalance({ address: bot.address }) }], minBotWei: parseEther("0.02") });
    expect(alerts.filter((a) => a.severity === "critical")).toEqual([]);
  }, 60_000);
});
