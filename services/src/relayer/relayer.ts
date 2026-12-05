import {
  BaseError,
  ContractFunctionRevertedError,
  formatGwei,
  hashTypedData,
  recoverTypedDataAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { tacForgeFactoryAbi, tacForgeMintAbi } from "../shared/abis.js";
import type { Config } from "../shared/config.js";
import { factoryDomain, launchAuthTypes, mintAuthTypes, mintDomain, refundAuthTypes } from "../shared/eip712.js";
import { log } from "../shared/log.js";
import { ethToTac, feeInTac } from "../shared/pricing.js";
import { NO_PERMIT, type LaunchRequest, type MintRequest, type RefundRequest } from "./schemas.js";
import { SerialQueue } from "./queue.js";

/** Conservative gas per action, including a permit and first-time storage writes (measured in test/integration), so a
 *  quoted maxRelayerFee is rarely too low. The signer is charged from a fresh estimate, not from these. */
export const QUOTE_GAS = { mint: 260_000n, mintGraduating: 900_000n, refund: 220_000n, launch: 2_900_000n } as const;
export const MIN_DEADLINE_SECONDS = 60n;
/** Gas for the extra TAC transfer that pays the relayer fee, added to a no-fee estimate before pricing. */
export const FEE_TRANSFER_GAS = 40_000n;

export class RelayError extends Error {
  constructor(
    readonly status: 400 | 402 | 409 | 422 | 429 | 503,
    readonly code: string,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Writer = {
  account: { address: Address };
  writeContract: (args: any) => Promise<Hex>;
};

export interface RelayerDeps {
  cfg: Config;
  client: PublicClient;
  wallet: Writer;
  queue?: SerialQueue;
  /** Seconds since epoch; injectable for tests. */
  now?: () => bigint;
}

export class Relayer {
  readonly queue: SerialQueue;
  private readonly inFlight = new Set<string>();
  private readonly now: () => bigint;

  constructor(private readonly d: RelayerDeps) {
    this.queue = d.queue ?? new SerialQueue(32);
    this.now = d.now ?? (() => BigInt(Math.floor(Date.now() / 1000)));
  }

  private assertEnabled() {
    if (!this.d.cfg.EXPERIMENTAL_GASLESS) {
      throw new RelayError(503, "experimental_disabled", "Gasless relaying is experimental and switched off on this relayer.");
    }
  }

  /** Current gas price, refusing to relay above the configured ceiling. */
  private async gasPrice(): Promise<bigint> {
    const fees = await this.d.client.estimateFeesPerGas();
    const price = fees.maxFeePerGas ?? (await this.d.client.getGasPrice());
    const cap = BigInt(Math.round(this.d.cfg.MAX_GAS_PRICE_GWEI * 1e9));
    if (price > cap) {
      throw new RelayError(503, "gas_too_high", `Gas is ${formatGwei(price)} gwei, above this relayer's ${this.d.cfg.MAX_GAS_PRICE_GWEI} gwei limit. Try later.`);
    }
    return price;
  }

  async fee(gasUnits: bigint, gasPrice?: bigint): Promise<bigint> {
    const price = gasPrice ?? (await this.gasPrice());
    const tacPerEth = await ethToTac(this.d.client, 10n ** 18n);
    return feeInTac(gasUnits, price, tacPerEth, this.d.cfg.FEE_MARGIN_BPS);
  }

  /** Suggested `maxRelayerFee` for a signer to put in their authorisation. */
  async quote(action: keyof typeof QUOTE_GAS) {
    const gasPrice = await this.gasPrice();
    return { action, gas: QUOTE_GAS[action], gasPriceWei: gasPrice, maxRelayerFee: await this.fee(QUOTE_GAS[action], gasPrice) };
  }

  private checkDeadline(deadline: bigint) {
    if (deadline < this.now() + MIN_DEADLINE_SECONDS) {
      throw new RelayError(422, "deadline_too_soon", "The signature expires too soon to be relayed safely.");
    }
  }

  private async checkLaunch(launch: Address) {
    const ok = await this.d.client.readContract({
      address: this.d.cfg.FACTORY_ADDRESS,
      abi: tacForgeFactoryAbi,
      functionName: "isLaunch",
      args: [launch],
    });
    if (!ok) throw new RelayError(400, "unknown_launch", "Not a launch created by the TacForge factory this relayer serves.");
  }

  private claim(key: string) {
    if (this.inFlight.has(key)) throw new RelayError(409, "in_flight", "This authorisation is already being relayed.");
    this.inFlight.add(key);
  }

  /**
   * Shared path: estimate gas, price the fee, refuse if it exceeds what was signed, simulate with the real fee, then send
   * through the serial queue. Returns once the transaction is broadcast.
   */
  private async submit(opts: {
    key: string;
    address: Address;
    abi: any;
    functionName: string;
    buildArgs: (relayerFee: bigint) => readonly unknown[];
    maxRelayerFee: bigint;
    /** TAC the relayer receives on-chain besides the fee (the graduation bounty on the last mint). */
    credit?: () => Promise<bigint>;
  }) {
    this.claim(opts.key);
    try {
      return await this.queue.run(async () => {
        const gasPrice = await this.gasPrice();
        const account = this.d.wallet.account.address;
        // Estimate with no fee first: a signer may hold enough for the real fee but not for the signed maximum.
        const estimate = async (fee: bigint) => {
          try {
            return await this.d.client.estimateContractGas({
              address: opts.address, abi: opts.abi, functionName: opts.functionName, args: opts.buildArgs(fee), account,
            } as any);
          } catch (e) {
            throw simulationError(e);
          }
        };
        const gasNoFee = await estimate(0n);
        const cost = await this.fee(gasNoFee + FEE_TRANSFER_GAS, gasPrice);
        const credit = (await opts.credit?.()) ?? 0n;
        const fee = cost > credit ? cost - credit : 0n;
        if (fee > opts.maxRelayerFee) {
          throw new RelayError(402, "fee_too_low", "The signed maxRelayerFee doesn't cover gas right now.", {
            requiredFee: fee.toString(),
          });
        }
        const gas = fee === 0n ? gasNoFee : await estimate(fee);
        try {
          await this.d.client.simulateContract({
            address: opts.address, abi: opts.abi, functionName: opts.functionName, args: opts.buildArgs(fee), account,
          } as any);
        } catch (e) {
          throw simulationError(e);
        }
        const hash = await this.d.wallet.writeContract({
          address: opts.address, abi: opts.abi, functionName: opts.functionName, args: opts.buildArgs(fee),
          gas: (gas * 12n) / 10n, maxFeePerGas: gasPrice,
        });
        log("info", "relayed", { action: opts.functionName, target: opts.address, txHash: hash, relayerFee: fee, credit, gas });
        return { txHash: hash, relayerFee: fee };
      });
    } finally {
      this.inFlight.delete(opts.key);
    }
  }

  async mint(r: MintRequest) {
    this.assertEnabled();
    this.checkDeadline(r.auth.deadline);
    await this.checkLaunch(r.launch);
    const domain = mintDomain(this.d.cfg.CHAIN_ID, r.launch);
    const message = r.auth;
    const signer = await recoverTypedDataAddress({ domain, types: mintAuthTypes, primaryType: "MintAuth", message, signature: r.signature });
    if (signer !== r.auth.payer) throw new RelayError(400, "bad_signature", "The signature is not from the payer.");
    await this.checkNonce(r.launch, tacForgeMintAbi, r.auth.payer, r.auth.nonce);
    const digest = hashTypedData({ domain, types: mintAuthTypes, primaryType: "MintAuth", message });
    const permit = r.permit ?? NO_PERMIT;
    return this.submit({
      key: digest, address: r.launch, abi: tacForgeMintAbi, functionName: "mintBySig",
      buildArgs: (fee) => [r.auth, r.signature, fee, permit], maxRelayerFee: r.auth.maxRelayerFee,
      credit: () => this.graduationCredit(r.launch),
    });
  }

  /** On the last (1,050th) mint the relayer that sends the transaction receives GRADUATION_BOUNTY, so it charges that much less. */
  private async graduationCredit(launch: Address): Promise<bigint> {
    const m = { address: launch, abi: tacForgeMintAbi } as const;
    const [minted, mints, bounty] = await Promise.all([
      this.d.client.readContract({ ...m, functionName: "minted" }) as Promise<bigint>,
      this.d.client.readContract({ ...m, functionName: "MINTS" }) as Promise<bigint>,
      this.d.client.readContract({ ...m, functionName: "GRADUATION_BOUNTY" }) as Promise<bigint>,
    ]);
    return minted === mints - 1n ? bounty : 0n;
  }

  async refund(r: RefundRequest) {
    this.assertEnabled();
    this.checkDeadline(r.auth.deadline);
    await this.checkLaunch(r.launch);
    const domain = mintDomain(this.d.cfg.CHAIN_ID, r.launch);
    const message = r.auth;
    const signer = await recoverTypedDataAddress({ domain, types: refundAuthTypes, primaryType: "RefundAuth", message, signature: r.signature });
    if (signer !== r.auth.holder) throw new RelayError(400, "bad_signature", "The signature is not from the holder.");
    await this.checkNonce(r.launch, tacForgeMintAbi, r.auth.holder, r.auth.nonce);
    const digest = hashTypedData({ domain, types: refundAuthTypes, primaryType: "RefundAuth", message });
    const permit = r.permit ?? NO_PERMIT;
    return this.submit({
      key: digest, address: r.launch, abi: tacForgeMintAbi, functionName: "refundBySig",
      buildArgs: (fee) => [r.auth, r.signature, fee, permit], maxRelayerFee: r.auth.maxRelayerFee,
    });
  }

  async launch(r: LaunchRequest) {
    this.assertEnabled();
    this.checkDeadline(r.auth.deadline);
    const factory = this.d.cfg.FACTORY_ADDRESS;
    const domain = factoryDomain(this.d.cfg.CHAIN_ID, factory);
    const message = { ...r.auth, params: r.params };
    const signer = await recoverTypedDataAddress({ domain, types: launchAuthTypes, primaryType: "LaunchAuth", message, signature: r.signature });
    if (signer !== r.auth.creator) throw new RelayError(400, "bad_signature", "The signature is not from the creator.");
    await this.checkNonce(factory, tacForgeFactoryAbi, r.auth.creator, r.auth.nonce);
    const digest = hashTypedData({ domain, types: launchAuthTypes, primaryType: "LaunchAuth", message });
    const permit = r.permit ?? NO_PERMIT;
    return this.submit({
      key: digest, address: factory, abi: tacForgeFactoryAbi, functionName: "createLaunchBySig",
      buildArgs: (fee) => [r.params, r.auth, r.signature, fee, permit], maxRelayerFee: r.auth.maxRelayerFee,
    });
  }

  private async checkNonce(address: Address, abi: any, signer: Address, nonce: bigint) {
    const used = (await this.d.client.readContract({ address, abi, functionName: "nonceUsed", args: [signer, nonce] })) as boolean;
    if (used) throw new RelayError(409, "nonce_used", "This authorisation has already been used.");
  }
}

/** Turn a revert into a client error with the contract's error name, without leaking internals. */
function simulationError(e: unknown): RelayError {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName ?? revert.signature ?? "unknown";
      return new RelayError(422, "would_revert", `The transaction would fail on-chain (${name}).`, { error: name });
    }
  }
  log("warn", "simulation failed", { err: e instanceof Error ? e.message.slice(0, 300) : String(e) });
  return new RelayError(422, "would_revert", "The transaction would fail on-chain.");
}
