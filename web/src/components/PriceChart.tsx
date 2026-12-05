import type { PricePoint } from "@/lib/data";
import { tac } from "@/lib/format";

/**
 * A simple price line: the price of 10,000 tokens in TAC at each point, with the mint price as a dashed reference.
 * Server-rendered SVG; the summary is the accessible name, and the data is in a visually hidden table.
 */
export function PriceChart({ points, mintPrice, symbol }: { points: PricePoint[]; mintPrice: bigint; symbol: string }) {
  if (points.length < 2) return <p className="small mute">Not enough trades yet to draw a price history.</p>;
  const W = 600, H = 160, P = 8;
  const vals = points.map((p) => Number(p.tacPerMint) / 1e18);
  const ref = Number(mintPrice) / 1e18;
  const lo = Math.min(...vals, ref), hi = Math.max(...vals, ref);
  const span = hi - lo || 1;
  const t0 = points[0].t, t1 = points[points.length - 1].t, tSpan = t1 - t0 || 1;
  const x = (t: number) => P + ((t - t0) / tSpan) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - lo) / span) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(" ");
  const first = points[0].tacPerMint, last = points[points.length - 1].tacPerMint;
  const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
  const label = `${symbol} price for 10,000 tokens: ${tac(first, 4)} TAC at the first point, ${tac(last, 4)} TAC now, ranging ${lo.toFixed(4)} to ${hi.toFixed(4)} TAC over ${points.length} points. Mint price ${tac(mintPrice)} TAC.`;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="none">
        <line x1={P} x2={W - P} y1={y(ref)} y2={y(ref)} className="chart-ref" />
        <path d={d} className="chart-line" />
      </svg>
      <figcaption className="xsmall mute">
        Price of 10,000 {symbol} in TAC, {day(t0)} to {day(t1)} UTC. Dashed line: the mint price ({tac(mintPrice)} TAC).
      </figcaption>
      <table className="sr-only">
        <caption>{symbol} price history</caption>
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">TAC per 10,000 {symbol}</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.t}><td>{day(p.t)}</td><td>{tac(p.tacPerMint, 4)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
