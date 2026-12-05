import type { Launch } from "./data";
import { rugSummary } from "./rugcheck";
import { refundsAvailable, type LaunchStatus } from "./status";

/** A launch flattened to plain values for client components (no bigints cross the server/client boundary). */
export type BoardRow = {
  mint: string; name: string; symbol: string; status: LaunchStatus;
  minted: number; priceWei: string; ageSec: number; leftSec: number;
  rugState: "pass" | "fail" | "pending"; rugText: string;
  test: boolean;
  /** Sepolia only: a TESTNET-ONLY 30-minute launch. */
  shortWindow?: boolean;
  /** A preview example (PREVIEW=1): not a real token. */
  example?: boolean;
};

export function toRow(l: Launch, now: bigint): BoardRow {
  const s = rugSummary(l.rug, refundsAvailable(l.status));
  return {
    mint: l.mint, name: l.name, symbol: l.symbol, status: l.status, minted: Number(l.minted), priceWei: l.price.toString(),
    ageSec: Number(now - l.createdAt), leftSec: Number(l.deadline - now), rugState: s.state, rugText: s.text, test: l.test, example: l.example, shortWindow: l.shortWindow,
  };
}

export type SortKey = "ticker" | "age" | "mints" | "deadline" | "status" | "rug";
const STATUS_ORDER: Record<LaunchStatus, number> = { minting: 0, "graduation-pending": 1, graduated: 2, "deadline-passed": 3, "graduation-failed": 4, refunding: 5, "pool-retired": 6 };
const RUG_ORDER = { fail: 0, pending: 1, pass: 2 } as const;

/** Sort rows; "deadline" puts launches still minting first, soonest deadline first. */
export function sortRows(rows: BoardRow[], key: SortKey, dir: "asc" | "desc"): BoardRow[] {
  const v = (r: BoardRow): number | string => {
    switch (key) {
      case "ticker": return r.symbol.toLowerCase();
      case "age": return r.ageSec;
      case "mints": return r.minted;
      case "deadline": return r.status === "minting" ? r.leftSec : Number.MAX_SAFE_INTEGER;
      case "status": return STATUS_ORDER[r.status];
      case "rug": return RUG_ORDER[r.rugState];
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    const c = x < y ? -1 : x > y ? 1 : a.symbol.localeCompare(b.symbol);
    return c * sign;
  });
}
