"use client";
import { useId, useState } from "react";
import { MINT_FEE, MINT_PRICE, MINT_SIZE, MINTS } from "@/lib/economics";
import { tac, tokens } from "@/lib/format";

const SUPPLY = 21_000_000n * 10n ** 18n;

/** Pick a number of mints; see what they cost, the tokens they give and the share of supply. Pure arithmetic. */
export function MintCalculator() {
  const id = useId();
  const [raw, setRaw] = useState("10");
  const n = /^\d{1,4}$/.test(raw) ? BigInt(raw) : null;
  const valid = n !== null && n >= 1n && n <= MINTS;
  const k = valid ? n! : 0n;
  const share = (part: bigint, whole: bigint) => `${(Number((part * 1_000_000n) / whole) / 10_000).toFixed(4)}%`;
  return (
    <div className="calc stack-s">
      <div className="calc-in">
        <label htmlFor={`${id}-n`} className="small">Number of mints (1 to 1,050)</label>
        <input id={`${id}-n`} className="num" inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} aria-invalid={!valid} aria-describedby={`${id}-out`} />
        <input type="range" min={1} max={Number(MINTS)} value={valid ? Number(k) : 1} onChange={(e) => setRaw(e.target.value)} aria-label="Number of mints, slider" />
      </div>
      {!valid && <p className="msg err small" role="alert">Enter a whole number from 1 to 1,050.</p>}
      <dl className="rows small" id={`${id}-out`} aria-live="polite">
        <div><dt>You pay</dt><dd className="num">{tac(k * (MINT_PRICE + MINT_FEE))} TAC <span className="mute">({tac(k * MINT_PRICE)} price + {tac(k * MINT_FEE)} fee)</span></dd></div>
        <div><dt>You get</dt><dd className="num">{tokens(k * MINT_SIZE)} tokens</dd></div>
        <div><dt>Share of the 21,000,000 supply</dt><dd className="num">{share(k * MINT_SIZE, SUPPLY)}</dd></div>
        <div><dt>Share of the 10,500,000 minted</dt><dd className="num">{share(k * MINT_SIZE, SUPPLY / 2n)}</dd></div>
        <div><dt>Transactions</dt><dd className="num">{k.toString()} <span className="mute">(one mint per transaction)</span></dd></div>
      </dl>
      <p className="xsmall mute">If the launch fails, all of it comes back: price and fee. After graduation the pool, not this table, sets the price.</p>
    </div>
  );
}
