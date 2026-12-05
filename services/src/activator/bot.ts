import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { erc20Abi, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { tacForgeActivatorAbi, tacForgeFactoryAbi } from "../shared/abis.js";
import { TACIT, type Config } from "../shared/config.js";
import { log } from "../shared/log.js";
import { ethToTac, feeInTac } from "../shared/pricing.js";
import { vetRecipe, type Recipe } from "./recipe.js";

const routerAbi = parseAbi([
  "struct ExitCall { address target; uint256 value; address token; uint256 amount; bool push; bytes data; }",
  "struct ExitRecipe { bytes32 exitedAsset; address feeAsset; address finalRecipient; uint64 deadline; uint256 nonce; ExitCall[] calls; address[] sweepTokens; uint256[] minOuts; }",
  "function escrowAddressFor(ExitRecipe recipe) view returns (address)",
]);

type Entry = { recipe: Recipe; escrow: Address; promisedTip: bigint; status: "waiting" | "sent" | "done" | "dropped"; txHash?: Hex; note?: string; failures: number };
type Writer = { account: { address: Address }; writeContract: (args: any) => Promise<Hex> };

export class ActivatorBot {
  private readonly entries = new Map<Address, Entry>();
  private readonly now: () => bigint;

  constructor(
    private readonly d: { cfg: Config; client: PublicClient; wallet: Writer; now?: () => bigint },
  ) {
    this.now = d.now ?? (() => BigInt(Math.floor(Date.now() / 1000)));
    this.load();
  }

  get activator(): Address {
    if (!this.d.cfg.ACTIVATOR_ADDRESS) throw new Error("ACTIVATOR_ADDRESS is not set");
    return this.d.cfg.ACTIVATOR_ADDRESS;
  }

  status(escrow: Address) {
    return this.entries.get(escrow);
  }

  get pending() {
    return [...this.entries.values()].filter((e) => e.status === "waiting").length;
  }

  /** Accepts a recipe to watch. Returns the escrow address Tacit's relay must settle the TAC exit into. */
  async submit(recipe: Recipe): Promise<{ escrow: Address; promisedTip: bigint }> {
    if (!this.d.cfg.EXPERIMENTAL_PRIVATE) throw new Error("experimental_disabled");
    if (this.pending >= 500) throw new Error("busy");
    const { promisedTip } = await vetRecipe(recipe, {
      activator: this.activator,
      nowSeconds: this.now(),
      isLaunch: (a) => this.d.client.readContract({ address: this.d.cfg.FACTORY_ADDRESS, abi: tacForgeFactoryAbi, functionName: "isLaunch", args: [a] }),
    });
    const escrow = await this.d.client.readContract({ address: TACIT.router, abi: routerAbi, functionName: "escrowAddressFor", args: [recipe as any] });
    if (!this.entries.has(escrow)) {
      this.entries.set(escrow, { recipe, escrow, promisedTip, status: "waiting", failures: 0 });
      this.save();
      log("info", "exit accepted", { escrow, promisedTip });
    }
    return { escrow, promisedTip };
  }

  /** One pass over waiting recipes: run each funded one whose tip covers gas. */
  async tick() {
    for (const e of this.entries.values()) {
      if (e.status !== "waiting") continue;
      if (this.now() > e.recipe.deadline) {
        this.finish(e, "dropped", "deadline passed");
        continue;
      }
      try {
        await this.tryActivate(e);
      } catch (err) {
        e.failures++;
        log("warn", "activation attempt failed", { escrow: e.escrow, failures: e.failures, err: (err as Error).message.slice(0, 200) });
        if (e.failures >= 20) this.finish(e, "dropped", "kept failing");
      }
    }
    this.save();
  }

  private async tryActivate(e: Entry) {
    const funded = await this.d.client.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [e.escrow] });
    if (funded === 0n) return; // the relay hasn't settled the exit yet
    const account = this.d.wallet.account.address;
    const args = [e.recipe] as const;
    const sim = await this.d.client.simulateContract({ address: this.activator, abi: tacForgeActivatorAbi, functionName: "activate", args: args as any, account });
    const tip = sim.result as bigint;
    const gas = await this.d.client.estimateContractGas({ address: this.activator, abi: tacForgeActivatorAbi, functionName: "activate", args: args as any, account });
    const fees = await this.d.client.estimateFeesPerGas();
    const gasPrice = fees.maxFeePerGas ?? 0n;
    const cap = BigInt(Math.round(this.d.cfg.MAX_GAS_PRICE_GWEI * 1e9));
    if (gasPrice > cap) return; // wait for cheaper gas; the recipe deadline bounds the wait
    const needed = feeInTac(gas, gasPrice, await ethToTac(this.d.client, 10n ** 18n), this.d.cfg.FEE_MARGIN_BPS);
    if (tip < needed) {
      e.note = `tip ${tip} below cost ${needed}; waiting for cheaper gas`;
      return;
    }
    const hash = await this.d.wallet.writeContract({ address: this.activator, abi: tacForgeActivatorAbi, functionName: "activate", args, gas: (gas * 12n) / 10n, maxFeePerGas: gasPrice });
    e.status = "sent";
    e.txHash = hash;
    log("info", "activation sent", { escrow: e.escrow, txHash: hash, tip, gas });
    const receipt = await this.d.client.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status === "success") this.finish(e, "done");
    else {
      e.status = "waiting";
      e.failures++;
      log("warn", "activation reverted on-chain", { escrow: e.escrow, txHash: hash });
    }
  }

  private finish(e: Entry, status: "done" | "dropped", note?: string) {
    e.status = status;
    e.note = note;
    log(status === "done" ? "info" : "warn", `exit ${status}`, { escrow: e.escrow, note });
  }

  private load() {
    const f = this.d.cfg.STATE_FILE;
    if (!f || !existsSync(f)) return;
    const raw = JSON.parse(readFileSync(f, "utf8"), (_k, v) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v));
    for (const e of raw as Entry[]) if (e.status === "waiting" || e.status === "sent") this.entries.set(e.escrow, { ...e, status: "waiting" });
  }

  private save() {
    const f = this.d.cfg.STATE_FILE;
    if (!f) return;
    const live = [...this.entries.values()].filter((e) => e.status === "waiting" || e.status === "sent");
    writeFileSync(`${f}.tmp`, JSON.stringify(live, (_k, v) => (typeof v === "bigint" ? `${v}n` : v)));
    renameSync(`${f}.tmp`, f);
  }
}
