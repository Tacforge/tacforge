"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { duration } from "@/lib/format";
import { sortRows, type BoardRow, type SortKey } from "@/lib/rows";
import { STATUS_LABEL } from "@/lib/status";
import { TEST_LAUNCH_LABEL } from "@/lib/team";
import { SHORT_WINDOW_LABEL } from "@/lib/tacit";
import { Progress } from "./Progress";
import { toneFor } from "@/lib/status";

const TOTAL = 1050;
const COLS: { key: SortKey | null; label: string; num?: boolean; first: "asc" | "desc" }[] = [
  { key: "ticker", label: "Launch", first: "asc" },
  { key: "mints", label: "Minted", first: "desc" },
  { key: null, label: "Mints left", num: true, first: "asc" },
  { key: "deadline", label: "Time left", num: true, first: "asc" },
  { key: "status", label: "Status", first: "asc" },
  { key: "rug", label: "Rug check", first: "asc" },
];

/** The launch board: one dense row per launch. Sortable on desktop; a compact list on mobile. */
export function Board({ rows }: { rows: BoardRow[] }) {
  const [key, setKey] = useState<SortKey>("mints");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  // The team's own test launches (src/lib/team.ts) are hidden unless the visitor asks to see them.
  const [showTests, setShowTests] = useState(false);
  const tests = rows.filter((r) => r.test).length;
  const shown = useMemo(() => (showTests ? rows : rows.filter((r) => !r.test)), [rows, showTests]);
  const sorted = useMemo(() => sortRows(shown, key, dir), [shown, key, dir]);
  const sortBy = (k: SortKey) => {
    if (k === key) setDir(dir === "asc" ? "desc" : "asc");
    else { setKey(k); setDir(COLS.find((c) => c.key === k)!.first); }
  };
  const timeLeft = (r: BoardRow) => (r.status === "minting" ? duration(r.leftSec) : r.status === "graduated" ? "—" : "ended");
  const label = COLS.find((c) => c.key === key)!.label.toLowerCase();

  return (
    <div className="board">
      <div className="board-tools">
        <p className="xsmall mute" aria-live="polite">{shown.length} {shown.length === 1 ? "launch" : "launches"}, sorted by {label} ({dir === "asc" ? "ascending" : "descending"})</p>
        {tests > 0 && (
          <label className="small board-tests">
            <input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} />
            Show the team&apos;s test launches ({tests})
          </label>
        )}
        <label className="field board-sort-mobile small">
          <span className="mute">Sort by</span>
          <select value={`${key}:${dir}`} onChange={(e) => { const [k, d] = e.target.value.split(":"); setKey(k as SortKey); setDir(d as "asc" | "desc"); }}>
            {COLS.filter((c) => c.key).flatMap((c) => [
              <option key={`${c.key}:asc`} value={`${c.key}:asc`}>{c.label}, ascending</option>,
              <option key={`${c.key}:desc`} value={`${c.key}:desc`}>{c.label}, descending</option>,
            ])}
          </select>
        </label>
      </div>
      <table>
        <caption className="sr-only">Launches. Column headers sort the table.</caption>
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.label} scope="col" className={c.num ? "n" : undefined} aria-sort={c.key && key === c.key ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                {c.key ? (
                  <button type="button" onClick={() => sortBy(c.key!)}>
                    {c.label}
                    <span className="arrow" aria-hidden="true">{key === c.key ? (dir === "asc" ? "↑" : "↓") : ""}</span>
                  </button>
                ) : <span className="board-th">{c.label}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.mint}>
              <td>
                <div className="tok">
                  <Link href={`/launch/${r.mint}`}>{r.symbol}</Link>
                  <span className="mute">{r.name}</span>
                  {r.example && <span className="pill example">Example</span>}
                  {r.test && <span className="xsmall test-tag">{TEST_LAUNCH_LABEL}</span>}
                  {r.shortWindow && <span className="xsmall test-tag">{SHORT_WINDOW_LABEL}</span>}
                </div>
              </td>
              <td>
                <div className="mints">
                  <span className="fig">{r.minted.toLocaleString("en-US")}<span className="mute"> / 1,050</span></span>
                  <Progress minted={r.minted} tone={toneFor(r.status)} label={`${r.symbol} mint progress`} mint={r.mint} thin />
                </div>
              </td>
              <td className="n">{(TOTAL - r.minted).toLocaleString("en-US")}</td>
              <td className="n">{timeLeft(r)}</td>
              <td><span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
              <td><span className={`check ${r.rugState}`}>{r.rugText}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="board-mobile">
        {sorted.map((r) => (
          <li key={r.mint}>
            <div className="line">
              <span><Link href={`/launch/${r.mint}`}>{r.symbol}</Link> <span className="mute">{r.name}</span></span>
              <span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span>
            </div>
            <Progress minted={r.minted} tone={toneFor(r.status)} label={`${r.symbol} mint progress (list)`} thin />
            <div className="line mono xsmall">
              <span>{r.minted.toLocaleString("en-US")} / 1,050 · {(TOTAL - r.minted).toLocaleString("en-US")} left</span>
              <span>{timeLeft(r)}</span>
            </div>
            <div className="line xsmall">
              <span className={`check ${r.rugState}`}>{r.rugText}</span>
              {r.example && <span className="pill example">Example</span>}
              {r.test && <span className="test-tag">{TEST_LAUNCH_LABEL}</span>}
              {r.shortWindow && <span className="test-tag">{SHORT_WINDOW_LABEL}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
