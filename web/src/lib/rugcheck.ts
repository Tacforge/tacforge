import type { Address } from "viem";

export type CheckState = "pass" | "fail" | "pending";
export type Check = { key: "factory" | "supply" | "lock" | "liquidity" | "price"; label: string; state: CheckState; detail: string };
export type RugCheck = { block: bigint; checks: Check[] };

const TOTAL_SUPPLY = 21_000_000n * 10n ** 18n;
const FIXED_PRICE = 25n * 10n ** 16n; // 0.25 TAC, TacForgeMint.PRICE
const eq = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * The rug-check panel, computed only from values read on-chain at `block`. Pure, so every pass/fail/pending case is
 * unit-tested. Nothing here is ever hard-coded to pass.
 */
export function rugCheck(r: {
  factoryKnows: boolean; mintFactory: Address; factory: Address; tokenMint: Address; mint: Address;
  totalSupply: bigint; unlocked: boolean; graduated: boolean; lpShares: bigint; poolTotalShares: bigint;
  price: bigint; fee: bigint; block: bigint;
}): RugCheck {
  const checks: Check[] = [];

  const fromFactory = r.factoryKnows && eq(r.mintFactory, r.factory) && eq(r.tokenMint, r.mint);
  checks.push({
    key: "factory", label: "Deployed by the TacForge factory",
    state: fromFactory ? "pass" : "fail",
    detail: fromFactory
      ? "The factory lists this launch, and the token was created by this launch's mint contract."
      : "This launch is not recognised by the TacForge factory. Do not mint.",
  });

  const fixed = r.totalSupply === TOTAL_SUPPLY;
  checks.push({
    key: "supply", label: "Supply fixed at 21,000,000",
    state: fixed && fromFactory ? "pass" : "fail",
    detail: fixed ? "Total supply is exactly 21,000,000. The token has no mint or burn function." : `Total supply reads ${r.totalSupply}, not 21,000,000.`,
  });

  const lockOk = r.unlocked === r.graduated;
  checks.push({
    key: "lock", label: "Transfer lock",
    state: lockOk ? "pass" : "fail",
    detail: !lockOk
      ? "The lock doesn't match the launch's state."
      : r.unlocked
        ? "Unlocked at graduation, permanently. Nothing can lock it again."
        : "Locked: no transfers, and no deposits into Tacit's pool, until graduation. Tokens unlock at graduation.",
  });

  const locked = r.graduated && r.lpShares > 0n && r.poolTotalShares >= r.lpShares + 1000n;
  checks.push({
    key: "liquidity", label: "Liquidity locked",
    state: !r.graduated ? "pending" : locked ? "pass" : "fail",
    detail: !r.graduated
      ? "Added automatically at graduation. Until then, every TAC paid stays in the mint contract for refunds."
      : locked
        ? `${r.lpShares.toLocaleString("en-US")} LP shares are held by the mint contract, which has no way to withdraw them.`
        : "The pool holds fewer shares than the launch locked.",
  });

  const priceOk = fromFactory && r.price === FIXED_PRICE && r.fee === FIXED_PRICE / 100n;
  checks.push({
    key: "price", label: "Fixed price and fee",
    state: priceOk ? "pass" : "fail",
    detail: priceOk
      ? "0.25 TAC per mint plus a 0.0025 TAC fee, the same for every launch. At graduation the mint price goes into the locked pool and the fees are the bounty for whoever sends the last mint; none go to the creator, the team or the Treasury."
      : "This launch's price or fee isn't the fixed 0.25 TAC + 1%.",
  });

  return { block: r.block, checks };
}

/**
 * One line for the board and the panel. Before graduation the liquidity check can't apply yet, so it is left out of the
 * count and named instead: "4/4 pass · liquidity locks at graduation". A pending item never counts as a failure.
 * A launch whose refunds are open will never graduate, so it says "refunds open" instead.
 */
export function rugSummary(r: RugCheck, refundsOpen = false): { state: CheckState; text: string } {
  const failed = r.checks.filter((c) => c.state === "fail").length;
  const pending = r.checks.filter((c) => c.state === "pending");
  const applicable = r.checks.length - pending.length;
  const passed = applicable - failed;
  const tail = refundsOpen ? " · refunds open" : pending.some((c) => c.key === "liquidity") ? " · liquidity locks at graduation" : "";
  if (failed) return { state: "fail", text: `${failed} failed${tail}` };
  return { state: "pass", text: `${passed}/${applicable} pass${tail}` };
}
