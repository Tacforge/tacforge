import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { formatEther, parseAbiItem, parseEther, type Address } from "viem";
import { assertChain, publicClientFor } from "../shared/chain.js";
import { loadConfig } from "../shared/config.js";
import { log } from "../shared/log.js";
import { Alerter } from "./alerts.js";
import { erc20Abi } from "viem";
import { TACIT } from "../shared/config.js";
import { evaluate, readLaunches, readPoolSuccessor, SWEEP_OVERDUE_SECONDS, type BotState } from "./checks.js";

/** Read-only: the monitor needs no key. Watched bot addresses are public (BOT_ADDRESSES=name:0x..,name:0x..). */
const cfg = loadConfig();
await assertChain(cfg);
const client = publicClientFor(cfg) as any;
const alerter = new Alerter(cfg.ALERT_WEBHOOK_URL || undefined);
const bots = (process.env.BOT_ADDRESSES ?? "")
  .split(",").filter(Boolean)
  .map((p) => { const [name, address] = p.split(":"); return { name: name!, address: address as Address }; });
const withdrawn = parseAbiItem("event Withdrawn(address indexed token, address indexed to, uint256 amount)");
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 amount)");

/** Latest TAC transfer from `bot` to the Treasury in the last 8 days (about 57,600 blocks), as a timestamp. */
async function lastSweep(bot: Address, head: bigint): Promise<bigint | undefined> {
  if (!cfg.TREASURY_ADDRESS) return undefined;
  const span = SWEEP_OVERDUE_SECONDS / 12n;
  const logs = await client.getLogs({ address: TACIT.tac, event: transfer, args: { from: bot, to: cfg.TREASURY_ADDRESS }, fromBlock: head > span ? head - span : 0n, toBlock: head });
  const last = logs.at(-1);
  return last ? (await client.getBlock({ blockNumber: last.blockNumber })).timestamp : undefined;
}

let lastOk = 0;
let lastBlock = 0n;
let failures = 0;
const active = new Set<string>();

async function pass() {
  const block = await client.getBlock();
  const [launches, poolSuccessor, gasPriceWei, botBalances] = await Promise.all([
    readLaunches(client, cfg.FACTORY_ADDRESS),
    readPoolSuccessor(client),
    client.getGasPrice(),
    Promise.all(bots.map(async (b): Promise<BotState> => ({
      ...b,
      balanceWei: await client.getBalance({ address: b.address }),
      tacWei: await client.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [b.address] }),
      lastSweepAt: await lastSweep(b.address, block.number),
    }))),
  ]);
  const alerts = evaluate({
    nowSeconds: block.timestamp, launches, poolSuccessor, gasPriceWei, bots: botBalances, minBotWei: parseEther(String(cfg.MIN_BOT_ETH)),
    sweep: { maxBotWei: parseEther(String(cfg.MAX_BOT_ETH)), minSweepTac: parseEther(String(cfg.SWEEP_MIN_TAC)) },
  });
  const now = new Set(alerts.map((a) => a.key));
  for (const a of alerts) await alerter.send(a);
  for (const k of active) if (!now.has(k)) alerter.clear(k);
  active.clear();
  for (const k of now) active.add(k);

  // Treasury spending: every outflow must appear in docs/TREASURY-LEDGER.md within 7 days.
  if (cfg.TREASURY_ADDRESS && lastBlock !== 0n) {
    const logs = await client.getLogs({ address: cfg.TREASURY_ADDRESS, event: withdrawn, fromBlock: lastBlock + 1n, toBlock: block.number });
    for (const l of logs) {
      await alerter.send({ key: `treasury-out:${l.transactionHash}:${l.logIndex}`, severity: "info", title: "Treasury spent funds",
        detail: `${formatEther(l.args.amount)} of ${l.args.token} to ${l.args.to} (tx ${l.transactionHash}). Publish it in the ledger within 7 days.` });
    }
  }
  // Each sweep is announced; the site's Treasury page lists it as "Relayer surplus".
  if (cfg.TREASURY_ADDRESS && lastBlock !== 0n && bots.length) {
    for (const b of bots) {
      const logs = await client.getLogs({ address: TACIT.tac, event: transfer, args: { from: b.address, to: cfg.TREASURY_ADDRESS }, fromBlock: lastBlock + 1n, toBlock: block.number });
      for (const l of logs) {
        await alerter.send({ key: `sweep:${l.transactionHash}:${l.logIndex}`, severity: "info", title: "Relayer surplus swept to the Treasury",
          detail: `${formatEther(l.args.amount)} TAC from ${b.name} (tx ${l.transactionHash}). It shows on the Treasury page as "Relayer surplus".` });
      }
    }
  }
  lastBlock = block.number;
  lastOk = Date.now();
  failures = 0;
  alerter.clear("monitor-failing");
  log("info", "monitor pass", { block: block.number, launches: launches.length, alerts: alerts.length });
}

async function loop() {
  try {
    await pass();
  } catch (e) {
    failures++;
    log("warn", "monitor pass failed", { failures, err: (e as Error).message.slice(0, 200) });
    if (failures >= 5) {
      await alerter.send({ key: "monitor-failing", severity: "warning", title: "Monitor can't read the chain", detail: `${failures} failed passes in a row: ${(e as Error).message.slice(0, 200)}` });
    }
  }
  setTimeout(loop, cfg.POLL_SECONDS * 1000);
}

const app = new Hono();
app.get("/health", (c) => {
  const stale = Date.now() - lastOk > cfg.POLL_SECONDS * 4000;
  return c.json({ ok: !stale, lastOk: new Date(lastOk).toISOString(), failures }, stale ? 503 : 200);
});
serve({ fetch: app.fetch, port: cfg.PORT });
log("info", "monitor started", { factory: cfg.FACTORY_ADDRESS, bots: bots.length, webhook: Boolean(cfg.ALERT_WEBHOOK_URL), minBotEth: formatEther(parseEther(String(cfg.MIN_BOT_ETH))) });
loop();
