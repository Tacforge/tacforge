import { formatUnits } from "viem";

/** TAC (18 decimals) with up to `dp` decimals, trailing zeros trimmed, thousands separated. */
export function tac(wei: bigint, dp = 4): string { // 4 decimals: the fixed fee is 0.0025 TAC
  const neg = wei < 0n;
  const v = neg ? -wei : wei;
  const s = formatUnits(v, 18);
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, dp).replace(/0+$/, "");
  const int = BigInt(i!).toLocaleString("en-US");
  return `${neg ? "−" : ""}${int}${frac ? `.${frac}` : ""}`;
}

/** Whole-token amounts (18 decimals), e.g. 20,000. */
export const tokens = (wei: bigint, dp = 0) => tac(wei, dp);

export const int = (n: bigint | number) => BigInt(n).toLocaleString("en-US");

/** "3d 4h", "5h 12m", "14m", "ended" — always relative to chain time, never the browser clock. */
export function duration(seconds: bigint | number): string {
  let s = Number(seconds);
  if (s <= 0) return "ended";
  const d = Math.floor(s / 86_400); s -= d * 86_400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(m, 1)}m`;
}

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
