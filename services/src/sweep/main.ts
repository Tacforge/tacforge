import { formatEther, getAddress, parseEther } from "viem";
import { assertChain, publicClientFor, walletClientFor } from "../shared/chain.js";
import { loadConfig } from "../shared/config.js";
import { log } from "../shared/log.js";
import { executeSweep, planSweep, readSweepInputs, treasuryOf } from "./sweep.js";

/**
 * `pnpm sweep` prints what a sweep would do and sends nothing. `pnpm sweep --send` does it.
 * Run weekly (docs/OPERATIONS.md §2). It needs the bot key, like the relayer.
 */
const cfg = loadConfig();
await assertChain(cfg);
const client = publicClientFor(cfg);
const wallet = walletClientFor(cfg);
const treasury = await treasuryOf(client, cfg.FACTORY_ADDRESS);
if (cfg.TREASURY_ADDRESS && getAddress(cfg.TREASURY_ADDRESS) !== getAddress(treasury)) {
  throw new Error(`TREASURY_ADDRESS ${cfg.TREASURY_ADDRESS} is not the factory's Treasury ${treasury}; refusing to sweep`);
}
const inputs = await readSweepInputs(client, wallet.account.address, { bufferWei: parseEther(String(cfg.GAS_BUFFER_ETH)), minSweepTac: parseEther(String(cfg.SWEEP_MIN_TAC)) });
const plan = planSweep(inputs);
log("info", "sweep plan", {
  bot: wallet.account.address, treasury, eth: formatEther(inputs.ethWei), tac: formatEther(inputs.tacWei),
  buffer: formatEther(inputs.bufferWei), swapTac: formatEther(plan.swapTac), sweepTac: formatEther(plan.sweepTac), uncovered: plan.uncovered,
});
if (plan.uncovered) log("warn", "fees did not cover gas this period: the ETH buffer can't be fully refilled; top it up and review FEE_MARGIN_BPS");
if (!process.argv.includes("--send")) {
  log("info", "dry run: nothing sent (pass --send to sweep)");
} else {
  const r = await executeSweep(client, wallet, plan, { treasury, slippageBps: 100 });
  log("info", "sweep done", { swapTxHash: r.swapTx, sweepTxHash: r.sweepTx, ethOut: r.ethOut === undefined ? undefined : formatEther(r.ethOut) });
}
