import { erc20Abi, formatEther, formatGwei, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { tacForgeFactoryAbi, tacForgeMintAbi, tacForgeTokenAbi } from "../shared/abis.js";
import { TACIT } from "../shared/config.js";
import type { Alert } from "./alerts.js";

const poolAbi = parseAbi([
  "function successor() view returns (address)",
  "function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)",
]);

export const MINTS = 1050n;
/** TacForgeMint.GRADUATION_RETRY_WINDOW (G16): 7 days after a failed sell-out, refunds open. */
export const GRADUATION_RETRY_WINDOW = 7n * 86_400n;
export const TOTAL_SUPPLY = 21_000_000n * 10n ** 18n;
/** Gas price above which the 2.625 TAC graduation bounty no longer covers graduation gas (~400k extra gas, SPEC §2.4). */
export const BOUNTY_COVERS_UP_TO_GWEI = 6.0;
/** v0 launch cap (TacForgeFactory.MAX_LAUNCHES) and the slot-squatting watch (SECURITY.md §5, I-5, accepted with monitoring). */
export const MAX_LAUNCHES = 25n;
export const SLOTS_LOW = 5n;
export const SQUAT_SAME_CREATOR = 3;
export const SQUAT_BURST = { count: 3, windowSeconds: 3600n };
const MINT_DURATION = 7n * 86_400n;

export type LaunchState = {
  mint: Address;
  token: Address;
  minted: bigint;
  graduated: boolean;
  refunding: boolean;
  /** When the launch sold out (0 until then). Sold out but not graduated and not refunding = GraduationPending (G16). */
  soldOutAt: bigint;
  deadline: bigint;
  escrowTac: bigint;
  outstandingTokens: bigint;
  owed: bigint;
  lpShares: bigint;
  poolTotalShares: bigint;
  creator: Address;
  createdAt: bigint;
};

export async function readLaunches(client: PublicClient, factory: Address): Promise<LaunchState[]> {
  const n = await client.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launchCount" });
  const out: LaunchState[] = [];
  for (let i = 0n; i < n; i++) {
    const mint = await client.readContract({ address: factory, abi: tacForgeFactoryAbi, functionName: "launches", args: [i] });
    const m = { address: mint, abi: tacForgeMintAbi } as const;
    const [token, minted, graduated, refunding, deadline, lpShares, poolId, creator, soldOutAt] = await Promise.all([
      client.readContract({ ...m, functionName: "TOKEN" }),
      client.readContract({ ...m, functionName: "minted" }),
      client.readContract({ ...m, functionName: "graduated" }),
      client.readContract({ ...m, functionName: "refunding" }),
      client.readContract({ ...m, functionName: "DEADLINE" }),
      client.readContract({ ...m, functionName: "lpShares" }),
      client.readContract({ ...m, functionName: "POOL_ID" }),
      client.readContract({ ...m, functionName: "CREATOR" }),
      client.readContract({ ...m, functionName: "soldOutAt" }),
    ]);
    const [escrowTac, heldByMint] = await Promise.all([
      client.readContract({ address: TACIT.tac, abi: erc20Abi, functionName: "balanceOf", args: [mint] }),
      client.readContract({ address: token as Address, abi: tacForgeTokenAbi, functionName: "balanceOf", args: [mint] }),
    ]);
    const outstandingTokens = TOTAL_SUPPLY - (heldByMint as bigint);
    const owed = graduated ? 0n : ((await client.readContract({ ...m, functionName: "refundQuote", args: [outstandingTokens] })) as bigint);
    const poolTotalShares = graduated
      ? (await client.readContract({ address: TACIT.pool, abi: poolAbi, functionName: "pools", args: [poolId as Hex] }))[6]
      : 0n;
    out.push({
      mint, token: token as Address, minted: minted as bigint, graduated: graduated as boolean, refunding: refunding as boolean,
      deadline: deadline as bigint, escrowTac, outstandingTokens, owed, lpShares: lpShares as bigint, poolTotalShares,
      creator: creator as Address, createdAt: (deadline as bigint) - MINT_DURATION, soldOutAt: soldOutAt as bigint,
    });
  }
  return out;
}

export type BotState = {
  name: string;
  address: Address;
  balanceWei: bigint;
  /** TAC the bot holds: collected fees not yet swept to the Treasury. */
  tacWei?: bigint;
  /** Time of the bot's latest TAC transfer to the Treasury within the last 8 days; undefined if none. */
  lastSweepAt?: bigint;
};
/** The sweep runs weekly; a day of slack before warning. */
export const SWEEP_OVERDUE_SECONDS = 8n * 86_400n;

/** Pure: turns observed state into alerts. Every rule here is unit-tested. */
export function evaluate(s: {
  nowSeconds: bigint;
  launches: LaunchState[];
  poolSuccessor: Address;
  gasPriceWei: bigint;
  bots: BotState[];
  minBotWei: bigint;
  /** Surplus sweep watch (docs/OPERATIONS.md §2). Optional so a monitor without a bot still works. */
  sweep?: { maxBotWei: bigint; minSweepTac: bigint };
}): Alert[] {
  const alerts: Alert[] = [];
  const zero = "0x0000000000000000000000000000000000000000";

  if (s.poolSuccessor !== zero) {
    alerts.push({
      key: "tacit-pool-retired", severity: "critical", title: "Tacit's ConfidentialPool has been retired",
      detail: `successor() = ${s.poolSuccessor}. Ungraduated launches can no longer mint and are refundable now. Graduated launches' liquidity is frozen in v0 (docs/V1-IDEAS.md). Update the site banner.`,
    });
  }

  for (const l of s.launches) {
    const id = l.mint;
    // G4: the escrow must always cover every outstanding token's refund.
    if (!l.graduated && l.escrowTac < l.owed) {
      alerts.push({ key: `escrow-short:${id}`, severity: "critical", title: "Launch escrow is short of refunds (G4 broken)",
        detail: `${id}: holds ${formatEther(l.escrowTac)} TAC, owes ${formatEther(l.owed)} TAC.` });
    }
    // G4: never more than 1,050 mints.
    if (l.minted > MINTS) {
      alerts.push({ key: `overmint:${id}`, severity: "critical", title: "Mint count above 1,050 (G4 broken)", detail: `${id}: minted ${l.minted}.` });
    }
    // G6: the launch's locked LP shares must still be in the pool.
    if (l.graduated && l.poolTotalShares < l.lpShares + 1000n) {
      alerts.push({ key: `lp-missing:${id}`, severity: "critical", title: "Locked liquidity missing from the pool (G6 broken)",
        detail: `${id}: pool totalShares ${l.poolTotalShares} < locked ${l.lpShares} + 1000.` });
    }
    if (l.graduated) {
      alerts.push({ key: `graduated:${id}`, severity: "info", title: "Launch graduated", detail: `${id} graduated into Tacit's AMM.` });
    } else if (l.soldOutAt > 0n && !l.refunding) {
      // G16: the sell-out's graduation reverted. Funds are safe in escrow; anyone can retry until the window ends.
      const until = l.soldOutAt + GRADUATION_RETRY_WINDOW;
      alerts.push({ key: `graduation-pending:${id}`, severity: "warning", title: "GraduationPending: graduation failed at sell-out",
        detail: `${id} sold out but creating its pool reverted. Funds stay in escrow. Find the cause (Tacit AMM paused? pool retired?), then anyone can call retryGraduation(). If it isn't graduated by ${new Date(Number(until) * 1000).toISOString()}, refunds open for every minter.` });
    } else if (l.refunding) {
      alerts.push({ key: `refunding:${id}`, severity: "warning", title: "Launch failed; refunds open", detail: `${id}: ${l.minted}/1,050 minted. Holders can refund in full.` });
    } else {
      const left = l.deadline - s.nowSeconds;
      if (left <= 0n) {
        alerts.push({ key: `deadline-passed:${id}`, severity: "warning", title: "Launch passed its deadline without graduating",
          detail: `${id}: ${l.minted}/1,050 minted. Anyone can open refunds; the site should prompt holders.` });
      } else if (left <= 86_400n && l.minted < MINTS) {
        alerts.push({ key: `deadline-24h:${id}`, severity: "info", title: "Launch deadline within 24 hours", detail: `${id}: ${l.minted}/1,050 minted.` });
      }
      if (MINTS - l.minted <= 5n && Number(formatGwei(s.gasPriceWei)) > BOUNTY_COVERS_UP_TO_GWEI) {
        alerts.push({ key: `bounty-short:${id}`, severity: "info", title: "Graduation bounty below gas cost right now",
          detail: `${id} is ${MINTS - l.minted} mints from graduation and gas is ${formatGwei(s.gasPriceWei)} gwei (bounty covers ≤ ${BOUNTY_COVERS_UP_TO_GWEI}). The mint page shows the warning.` });
      }
    }
  }

  // I-5: launch slots. Every new launch is announced; a nearly full cap, one creator holding several slots, or a burst
  // of launches within an hour are flagged so the team can look at them (they can't be removed: no admin powers).
  const count = BigInt(s.launches.length);
  for (const [i, l] of s.launches.entries()) {
    alerts.push({ key: `launch-created:${l.mint}`, severity: "info", title: `New launch (${i + 1} of ${MAX_LAUNCHES})`,
      detail: `${l.mint} by ${l.creator}.` });
  }
  if (count >= MAX_LAUNCHES) {
    alerts.push({ key: "slots-full", severity: "warning", title: "All launch slots are used", detail: `${count} of ${MAX_LAUNCHES}. The beta takes no more launches.` });
  } else if (MAX_LAUNCHES - count <= SLOTS_LOW) {
    alerts.push({ key: `slots-low:${count}`, severity: "warning", title: `Only ${MAX_LAUNCHES - count} launch slots left`, detail: `${count} of ${MAX_LAUNCHES} used.` });
  }
  const byCreator = new Map<string, number>();
  for (const l of s.launches) byCreator.set(l.creator.toLowerCase(), (byCreator.get(l.creator.toLowerCase()) ?? 0) + 1);
  for (const [creator, n] of byCreator) {
    if (n >= SQUAT_SAME_CREATOR) {
      alerts.push({ key: `squat-creator:${creator}:${n}`, severity: "warning", title: "One creator holds several launch slots",
        detail: `${creator} created ${n} of the ${MAX_LAUNCHES} launches. Possible slot squatting (I-5). Review before the announcement.` });
    }
  }
  const times = s.launches.map((l) => l.createdAt).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 0; i + SQUAT_BURST.count - 1 < times.length; i++) {
    const last = times[i + SQUAT_BURST.count - 1]!;
    if (last - times[i]! <= SQUAT_BURST.windowSeconds) {
      alerts.push({ key: `squat-burst:${times[i]}`, severity: "warning", title: "Burst of launches",
        detail: `${SQUAT_BURST.count} or more launches within an hour, starting at ${new Date(Number(times[i]) * 1000).toISOString()}. Possible slot squatting (I-5).` });
      break;
    }
  }

  for (const b of s.bots) {
    if (b.balanceWei < s.minBotWei) {
      alerts.push({ key: `bot-low:${b.address}`, severity: "warning", title: `${b.name} wallet is low on ETH`,
        detail: `${b.address} has ${formatEther(b.balanceWei)} ETH (minimum ${formatEther(s.minBotWei)}).` });
    }
    if (!s.sweep) continue;
    // "0% to the team": the bot keeps only its gas buffer; fees above it go to the Treasury every week.
    if (b.balanceWei > s.sweep.maxBotWei) {
      alerts.push({ key: `bot-eth-high:${b.address}`, severity: "warning", title: `${b.name} wallet holds more ETH than its gas buffer`,
        detail: `${b.address} has ${formatEther(b.balanceWei)} ETH (cap ${formatEther(s.sweep.maxBotWei)}). Move the excess to the Treasury and record it.` });
    }
    const tac = b.tacWei ?? 0n;
    const overdue = b.lastSweepAt === undefined || s.nowSeconds - b.lastSweepAt > SWEEP_OVERDUE_SECONDS;
    if (tac >= s.sweep.minSweepTac && overdue) {
      alerts.push({ key: `sweep-overdue:${b.address}`, severity: "warning", title: `${b.name} surplus sweep is overdue`,
        detail: `${b.address} holds ${formatEther(tac)} TAC in fees and hasn't swept to the Treasury in over 8 days. Run: pnpm sweep --send` });
    }
  }
  return alerts;
}

export async function readPoolSuccessor(client: PublicClient): Promise<Address> {
  return client.readContract({ address: TACIT.pool, abi: poolAbi, functionName: "successor" });
}
