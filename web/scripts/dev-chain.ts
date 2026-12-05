/**
 * Local development chain for the TacForge web app.
 *
 * Starts Anvil on a fork of Ethereum mainnet at a pinned block (chain id 31337, so it can never be mistaken for
 * mainnet), deploys TacForge with contracts/script/Deploy.s.sol, and seeds launches in every state with REAL local
 * transactions (no mocked data). It then writes the addresses to web/.env.local. The site shows a "LOCAL TEST DATA"
 * banner for this chain.
 *
 *   pnpm dev:chain          # start anvil + deploy + seed, keep anvil running (Ctrl-C to stop)
 *   pnpm dev                # in another terminal
 *
 * No private keys: every account is impersonated on the local node. The Treasury owner is a real 2-of-3 Safe (Safe's own
 * mainnet factory and singleton, on the fork) whose signers are local test addresses.
 */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createTestClient, defineChain, encodeFunctionData, erc20Abi, getAddress, http, keccak256, parseAbi, parseEther,
  publicActions, toHex, walletActions, type Address,
} from "viem";
import { tacForgeFactoryAbi, tacForgeMintAbi, tacForgeTokenAbi, treasuryAbi } from "../src/lib/abis";
import { teamFor } from "../src/lib/team";

const FORK_RPC = process.env.MAINNET_RPC_URL ?? "https://eth-mainnet.public.blastapi.io";
const FORK_BLOCK = 26_560_000n;
const PORT = Number(process.env.DEV_CHAIN_PORT ?? 8545);
const RPC = `http://127.0.0.1:${PORT}`;
const CHAIN_ID = 31337;
const CONTRACTS = join(import.meta.dirname, "../../contracts");
const ENV_FILE = join(import.meta.dirname, "../.env.local");

const POOL = "0x000000000Ed1eabD231Be41d93b719056F7febFC" as const;
const TAC = "0xA1313eb9f3A445606D9583bcAc3ebeB56a858279" as const;
const AMM = "0x00000000E36C7EC997CC59DCda9E03673B448119" as const;
const TAC_ID = "0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b" as const;
// Safe v1.4.1 mainnet contracts (present on the fork): the Treasury owner is a real 2-of-3 Safe with local test signers.
const SAFE_FACTORY = "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67" as const;
const SAFE_SINGLETON_L2 = "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762" as const;
const SAFE_FALLBACK = "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99" as const;
const safeFactoryAbi = parseAbi(["function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) returns (address)"]);
const safeSetupAbi = parseAbi(["function setup(address[] owners, uint256 threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)"]);

const chain = defineChain({ id: CHAIN_ID, name: "Local mainnet fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const c = createTestClient({ mode: "anvil", chain, transport: http(RPC) }).extend(publicActions).extend(walletActions);
const ammAbi = parseAbi(["function swapPublic(bytes32,bytes32,uint32,uint256,uint256,uint64,address) payable returns (uint256)"]);
const tacMintAbi = parseAbi(["function mint(address,uint256)"]);

/** Deterministic local addresses, e.g. acct("minter", 3). */
const acct = (label: string, i = 0) => getAddress(`0x${keccak256(toHex(`tacforge-dev:${label}:${i}`)).slice(26)}`);

async function send(from: Address, to: Address, data: `0x${string}`) {
  const hash = await c.sendTransaction({ account: from, to, data, chain: null });
  const r = await c.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx from ${from} to ${to} reverted`);
  return r;
}

async function fund(who: Address, tac: bigint) {
  await c.setBalance({ address: who, value: parseEther("10") });
  if (tac > 0n) await send(POOL, TAC, encodeFunctionData({ abi: tacMintAbi, functionName: "mint", args: [who, tac] }));
}

async function warp(seconds: number) {
  await c.increaseTime({ seconds });
  await c.mine({ blocks: 1 });
}

async function startAnvil() {
  try {
    await c.getChainId();
    console.log(`anvil already running on ${RPC}; reusing it`);
    return null;
  } catch {}
  const p = spawn("anvil", ["--fork-url", FORK_RPC, "--fork-block-number", String(FORK_BLOCK), "--chain-id", String(CHAIN_ID), "--port", String(PORT), "--auto-impersonate", "--silent"], { stdio: "inherit" });
  for (let i = 0; i < 150; i++) {
    try {
      await c.getChainId();
      return p;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error("anvil did not start");
}

async function main() {
  const anvil = await startAnvil();
  await c.setNextBlockBaseFeePerGas({ baseFeePerGas: 10n ** 9n }); // the pinned block sits in a gas spike; use 1 gwei
  await c.mine({ blocks: 1 });
  const signers = [0, 1, 2].map((i) => acct("safe-signer", i));
  const DEPLOYER = acct("deployer");
  await c.setBalance({ address: DEPLOYER, value: parseEther("10") });
  const initializer = encodeFunctionData({ abi: safeSetupAbi, functionName: "setup", args: [signers, 2n, "0x0000000000000000000000000000000000000000", "0x", SAFE_FALLBACK, "0x0000000000000000000000000000000000000000", 0n, "0x0000000000000000000000000000000000000000"] });
  const { result: OWNER } = await c.simulateContract({ account: DEPLOYER, address: SAFE_FACTORY, abi: safeFactoryAbi, functionName: "createProxyWithNonce", args: [SAFE_SINGLETON_L2, initializer, 1n] });
  await send(DEPLOYER, SAFE_FACTORY, encodeFunctionData({ abi: safeFactoryAbi, functionName: "createProxyWithNonce", args: [SAFE_SINGLETON_L2, initializer, 1n] }));
  await c.setBalance({ address: OWNER, value: parseEther("10") });
  console.log(`Treasury owner: 2-of-3 Safe ${OWNER}`);

  console.log("deploying TacForge (contracts/script/Deploy.s.sol)…");
  execFileSync("forge", ["script", "script/Deploy.s.sol", "--rpc-url", RPC, "--broadcast", "--unlocked", "--sender", DEPLOYER, "--slow"], {
    cwd: CONTRACTS, stdio: "pipe", env: { ...process.env, TREASURY_OWNER: OWNER },
  });
  const run = JSON.parse(readFileSync(join(CONTRACTS, `broadcast/Deploy.s.sol/${CHAIN_ID}/run-latest.json`), "utf8"));
  const addr = (n: string) => getAddress(run.transactions.find((t: any) => t.contractName === n).contractAddress);
  const factory = addr("TacForgeFactory"), treasury = addr("Treasury"), activator = addr("TacForgeActivator");
  const fromBlock = BigInt(run.receipts[0].blockNumber);

  const minters = Array.from({ length: 40 }, (_, i) => acct("minter", i));
  for (const m of minters) await fund(m, parseEther("200"));

  async function launch(label: string, name: string, symbol: string, uri: string) {
    const creator = acct("creator", label.length + name.length);
    await fund(creator, parseEther("100"));
    await send(creator, TAC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [factory, parseEther("20")] }));
    await send(creator, factory, encodeFunctionData({ abi: tacForgeFactoryAbi, functionName: "createLaunch", args: [{ name, symbol, metadataURI: uri }] }));
    const n = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launchCount" });
    const mint = await c.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [n - 1n] });
    for (const m of minters) await send(m, TAC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [mint, 2n ** 255n] }));
    console.log(`  ${symbol}: launch ${mint}`);
    return mint;
  }
  async function mints(mint: Address, count: number, offset = 0) {
    for (let i = 0; i < count; i++) {
      const m = minters[(i + offset) % minters.length]!;
      await send(m, mint, encodeFunctionData({ abi: tacForgeMintAbi, functionName: "mint", args: [m] }));
    }
  }

  console.log("seeding launches with real local transactions…");
  // 1. A launch that misses its deadline and is refunding.
  const failed = await launch("failed", "Paper Lantern", "LNTN", "");
  await mints(failed, 37);
  await warp(8 * 86_400);
  await send(minters[0]!, failed, encodeFunctionData({ abi: tacForgeMintAbi, functionName: "openRefunds" }));
  const token0 = await c.readContract({ address: failed, abi: tacForgeMintAbi, functionName: "TOKEN" });
  for (const m of minters.slice(0, 2)) {
    const bal = await c.readContract({ address: token0, abi: tacForgeTokenAbi, functionName: "balanceOf", args: [m] });
    await send(m, token0, encodeFunctionData({ abi: tacForgeTokenAbi, functionName: "approve", args: [failed, bal] }));
    await send(m, failed, encodeFunctionData({ abi: tacForgeMintAbi, functionName: "refund", args: [bal] }));
  }

  // 2. A launch that graduates into Tacit's AMM, then trades publicly.
  const grad = await launch("graduated", "Copper Kettle", "KTTL", "");
  await mints(grad, 1050);
  const gradToken = await c.readContract({ address: grad, abi: tacForgeMintAbi, functionName: "TOKEN" });
  const gradTokenId = await c.readContract({ address: grad, abi: tacForgeMintAbi, functionName: "TOKEN_ASSET_ID" });
  const trader = acct("trader");
  await fund(trader, parseEther("500"));
  const deadline = BigInt((await c.getBlock()).timestamp) + 3600n;
  await send(trader, TAC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AMM, 2n ** 255n] }));
  await send(trader, AMM, encodeFunctionData({ abi: ammAbi, functionName: "swapPublic", args: [TAC_ID, gradTokenId, 30, parseEther("5"), 0n, deadline, trader] }));
  await send(trader, gradToken, encodeFunctionData({ abi: tacForgeTokenAbi, functionName: "approve", args: [AMM, 2n ** 255n] }));
  await send(trader, AMM, encodeFunctionData({ abi: ammAbi, functionName: "swapPublic", args: [gradTokenId, TAC_ID, 30, parseEther("90000"), 0n, deadline, trader] }));
  await warp(86_400);

  // 3. A launch in the middle of its mint.
  const mid = await launch("mid", "Lantern Moth", "MOTH", "");
  await mints(mid, 212, 3);
  await warp(2 * 86_400);

  // 4. A launch two mints from graduation.
  const near = await launch("near", "Night Heron", "HERON", "");
  await mints(near, 1048, 7);
  await warp(20 * 3600);

  // 5. A launch created a few hours ago.
  const fresh = await launch("fresh", "Saltmarsh", "SALT", "");
  await mints(fresh, 9, 11);
  await warp(3 * 3600);

  // 6. A team test launch, like mainnet's "Refund Test" (docs/LAUNCH-CHECKLIST.md §4). Its address is listed in
  //    src/lib/team.ts, so the site labels it and the board hides it by default.
  const rftest = await launch("refund-test", "Refund Test", "RFTEST", "");
  await mints(rftest, 3, 13);
  const listed = teamFor(CHAIN_ID).testLaunches;
  if (!listed.includes(getAddress(rftest))) console.warn(`  ! RFTEST is at ${rftest}, but src/lib/team.ts lists ${listed.join(", ")}: update it`);

  // A weekly relayer surplus sweep (services/src/sweep): the bot wallet sends its spare TAC fees to the Treasury,
  // keeping only its ETH gas buffer. The Treasury page lists it as "Relayer surplus".
  const BOT = acct("relayer-bot");
  await fund(BOT, parseEther("3.5"));
  await send(BOT, TAC, encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [treasury, parseEther("3.5")] }));
  await c.setBalance({ address: BOT, value: parseEther("0.05") });

  // A Treasury spend, so the Treasury page shows an outflow. Locally the Safe is impersonated instead of collecting
  // 2 signatures; on mainnet a spend is a Safe transaction signed by 2 of its signers.
  await send(OWNER, treasury, encodeFunctionData({ abi: treasuryAbi, functionName: "withdraw", args: [TAC, acct("audit-fund"), parseEther("5")] }));

  writeFileSync(ENV_FILE, [
    "# Written by scripts/dev-chain.ts. LOCAL TEST DATA: a mainnet fork on chain id 31337. Public addresses only.",
    "TACFORGE_NETWORK=local",
    `TACFORGE_CHAIN_ID=${CHAIN_ID}`,
    `TACFORGE_RPC_URL=${RPC}`,
    `TACFORGE_FACTORY=${factory}`,
    `TACFORGE_TREASURY=${treasury}`,
    `TACFORGE_ACTIVATOR=${activator}`,
    `TACFORGE_FROM_BLOCK=${fromBlock}`,
    "TACFORGE_EXPERIMENTAL_PRIVATE=0",
    "TACFORGE_EXPERIMENTAL_GASLESS=0",
    "",
  ].join("\n"));
  console.log(`\nfactory ${factory}\ntreasury ${treasury}\nwrote ${ENV_FILE}`);

  if (anvil) {
    console.log(`\nanvil is running on ${RPC} (chain ${CHAIN_ID}). Ctrl-C to stop.`);
    process.on("SIGINT", () => { anvil.kill(); process.exit(0); });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
