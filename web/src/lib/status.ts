export type LaunchStatus = "minting" | "graduated" | "refunding" | "deadline-passed" | "pool-retired" | "graduation-pending" | "graduation-failed";

export const STATUS_LABEL: Record<LaunchStatus, string> = {
  minting: "Live",
  graduated: "Graduated",
  refunding: "Refunding",
  "deadline-passed": "Missed deadline",
  "pool-retired": "Pool retired",
  "graduation-pending": "Graduation pending",
  "graduation-failed": "Graduation failed",
};

/** TacForgeMint.GRADUATION_RETRY_WINDOW (G16). */
export const GRADUATION_RETRY_WINDOW = 7n * 86_400n;

/** One status per launch, from on-chain fields read at the same block. Mirrors TacForgeMint.refundable() (G13, G16). */
export function launchStatus(s: { graduated: boolean; refunding: boolean; deadline: bigint; now: bigint; poolRetired: boolean; soldOutAt?: bigint }): LaunchStatus {
  if (s.graduated) return "graduated";
  if (s.refunding) return "refunding";
  if (s.poolRetired) return "pool-retired";
  const soldOutAt = s.soldOutAt ?? 0n;
  if (soldOutAt > 0n) return s.now > soldOutAt + GRADUATION_RETRY_WINDOW ? "graduation-failed" : "graduation-pending";
  if (s.now > s.deadline) return "deadline-passed";
  return "minting";
}

/** Refunds are available now (or can be opened by the first refunder). */
export const refundsAvailable = (st: LaunchStatus) => st === "refunding" || st === "deadline-passed" || st === "pool-retired" || st === "graduation-failed";

/** How a progress bar is drawn: ember only while live, ink when complete, muted when it failed. */
export const toneFor = (status: string): "live" | "done" | "off" =>
  status === "minting" ? "live" : status === "graduated" || status === "graduation-pending" ? "done" : "off";
