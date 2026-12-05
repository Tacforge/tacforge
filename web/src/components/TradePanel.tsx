"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { erc20Abi, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { tac, tokens } from "@/lib/format";
import { translateError } from "@/lib/errors";
import { IMPACT, impactLevel, pctFromPpm, parseSlippage, QuoteError, quoteExactIn, sellAmount, SLIPPAGE, align, type Quote } from "@/lib/quote";
import { AMM, approveCall, swapTx, TAC, TAC_ASSET_ID } from "@/lib/tx";
import { SoonButton } from "./SoonButton";
import { useWallet } from "./Wallet";

const POOL = "0x000000000Ed1eabD231Be41d93b719056F7febFC" as const;
const poolAbi = parseAbi(["function pools(bytes32) view returns (bool init, bytes32 assetA, bytes32 assetB, uint256 reserveA, uint256 reserveB, uint32 feeBps, uint256 totalShares)"]);
const E18 = 10n ** 18n;

export type TradeState = "trading" | "before" | "pending";
export type TradePanelProps = {
  state: TradeState;
  token: string; tokenAssetId: string; poolId: string; symbol: string;
  /** Reserves and fee as read on the server (wei strings); refreshed from the chain on every input change when live. */
  pool: { tacReserve: string; tokenReserve: string; feeBps: number } | null;
  experimentalPrivate: boolean; tacitAppUrl: string;
};
type Reserves = { tac: bigint; token: bigint; feeBps: number };
type Step = { phase: "idle" | "approving" | "swapping" | "done" | "error"; message: string | null; hash: Hex | null };

/** Example balances for preview mode, so the percentage buttons do something visible. */
const PREVIEW_BALANCE = { tac: 25n * E18, token: 250_000n * E18 };

/**
 * Buy and sell a graduated token against TAC, as a front end to Tacit's public AMM only: the wallet calls
 * TacitPublicAmm.swapPublic itself (exact in, minimum out, deadline). TacForge holds nothing and takes no fee.
 */
export function TradePanel(p: TradePanelProps) {
  const router = useRouter();
  const { account, reader, connect, wallet, cfg } = useWallet();
  const preview = cfg.preview;
  const enabled = p.state === "trading" && !!p.pool;
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState<number>(SLIPPAGE.defaultBps);
  const [customSlip, setCustomSlip] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [step, setStep] = useState<Step>({ phase: "idle", message: null, hash: null });
  const [reserves, setReserves] = useState<Reserves | null>(p.pool ? { tac: BigInt(p.pool.tacReserve), token: BigInt(p.pool.tokenReserve), feeBps: p.pool.feeBps } : null);
  const [bal, setBal] = useState<{ account: string; tac: bigint; token: bigint; allowance: bigint } | null>(null);
  const [nonce, setNonce] = useState(0);

  const inSym = side === "buy" ? "TAC" : p.symbol;
  const outSym = side === "buy" ? p.symbol : "TAC";
  const tokenIn = (side === "buy" ? TAC : p.token) as Address;
  const balances = preview ? { tac: PREVIEW_BALANCE.tac, token: PREVIEW_BALANCE.token } : account && bal?.account === account ? bal : null;
  const balIn = balances ? (side === "buy" ? balances.tac : balances.token) : null;

  let amountIn: bigint | null = null;
  try { amountIn = /^\d+(\.\d{0,18})?$/.test(amount.trim()) ? parseUnits(amount.trim(), 18) : null; } catch { amountIn = null; }

  // Live: re-read the pool's reserves (debounced) whenever the input changes, so the quote is for the pool as it is now.
  useEffect(() => {
    if (preview || !enabled) return;
    const id = setTimeout(() => {
      reader.readContract({ address: POOL, abi: poolAbi, functionName: "pools", args: [p.poolId as Hex] }).then((r) => {
        if (!r[0]) return;
        const tacIsA = r[1].toLowerCase() === TAC_ASSET_ID;
        setReserves({ tac: (tacIsA ? r[3] : r[4]) * 10n ** 10n, token: (tacIsA ? r[4] : r[3]) * 10n ** 10n, feeBps: r[5] });
      }, () => {});
    }, 250);
    return () => clearTimeout(id);
  }, [amount, side, nonce, preview, enabled, reader, p.poolId]);

  // Live: the connected wallet's balances and its allowance to the AMM for the token being sold.
  useEffect(() => {
    if (preview || !account || !enabled) return;
    let live = true;
    Promise.all([
      reader.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
      reader.readContract({ address: p.token as Address, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
      reader.readContract({ address: tokenIn, abi: erc20Abi, functionName: "allowance", args: [account, AMM] }),
    ]).then(([t, k, a]) => { if (live) setBal({ account, tac: t, token: k, allowance: a }); }, () => {});
    return () => { live = false; };
  }, [account, reader, p.token, tokenIn, nonce, preview, enabled]);

  const quote = useMemo((): { q: Quote | null; err: string | null } => {
    if (!reserves || !amountIn || amountIn === 0n) return { q: null, err: null };
    try {
      return { q: quoteExactIn({ amountIn, reserveIn: side === "buy" ? reserves.tac : reserves.token, reserveOut: side === "buy" ? reserves.token : reserves.tac, feeBps: reserves.feeBps, slippageBps: slip }), err: null };
    } catch (e) {
      return { q: null, err: e instanceof QuoteError ? e.message : "No quote for that amount." };
    }
  }, [reserves, amountIn, side, slip]);
  const q = quote.q;
  const level = q ? impactLevel(q.impactPpm) : "ok";
  const overBalance = !!q && balIn !== null && q.amountIn > balIn;
  const needsApproval = !preview && !!q && !!bal && bal.allowance < q.amountIn;
  const blockedByImpact = level === "red" && !confirmed;

  const setPreset = (v: bigint) => { setAmount(fmtInput(v)); setConfirmed(false); };
  const switchSide = (s: "buy" | "sell") => { setSide(s); setAmount(""); setConfirmed(false); setStep({ phase: "idle", message: null, hash: null }); };

  const approve = async () => {
    if (!q) return;
    try {
      const { account: a, client } = await wallet();
      const call = approveCall({ token: tokenIn, spender: AMM, amount: q.amountIn }); // the exact amount, never unlimited
      setStep({ phase: "approving", message: `Approve ${fmt(q.amountIn, inSym)} ${inSym} in your wallet…`, hash: null });
      await reader.call({ account: a, to: call.to, data: call.data });
      const hash = await client.sendTransaction({ account: a, to: call.to, data: call.data, chain: client.chain });
      setStep({ phase: "approving", message: "Waiting for the approval to confirm…", hash });
      const r = await reader.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("reverted");
      setStep({ phase: "idle", message: "Approved. Now swap.", hash });
      setNonce((n) => n + 1);
    } catch (e) {
      setStep({ phase: "error", message: translateError(e, "swap"), hash: null });
    }
  };

  const swap = async () => {
    if (!q) return;
    try {
      const { account: a, client } = await wallet();
      const block = await reader.getBlock();
      const tx = swapTx({
        assetIn: (side === "buy" ? TAC_ASSET_ID : p.tokenAssetId) as Hex, assetOut: (side === "buy" ? p.tokenAssetId : TAC_ASSET_ID) as Hex,
        tokenIn, amountIn: q.amountIn, quote: q.amountOut, slippageBps: slip, deadline: block.timestamp + 600n, to: a,
      });
      setStep({ phase: "swapping", message: "Confirm the swap in your wallet…", hash: null });
      await reader.call({ account: a, to: tx.call.to, data: tx.call.data });
      const hash = await client.sendTransaction({ account: a, to: tx.call.to, data: tx.call.data, chain: client.chain });
      setStep({ phase: "swapping", message: "Waiting for the block…", hash });
      const r = await reader.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("reverted");
      setStep({ phase: "done", message: "Swap confirmed.", hash });
      setAmount(""); setConfirmed(false); setNonce((n) => n + 1);
      router.refresh();
    } catch (e) {
      setStep({ phase: "error", message: translateError(e, "swap"), hash: null });
    }
  };

  const busy = step.phase === "approving" || step.phase === "swapping";
  const disabled = !enabled;

  // Before the pool exists the panel stays small: what will happen, and the disabled action. No dead form.
  if (!enabled) {
    return (
      <section className="action trade trade-closed" aria-labelledby="trade-h">
        <h2 id="trade-h">Trade</h2>
        {p.state === "pending"
          ? <p className="notice small" role="note">Trading opens once graduation completes.</p>
          : <p className="notice small" role="note">Trading opens automatically when this launch sells out.</p>}
        <p className="xsmall mute">TacForge takes 0% on trades; only Tacit&apos;s AMM pool fee applies.</p>
        <button type="button" className="btn secondary block" disabled>{p.state === "pending" ? "Trading opens after graduation" : "Trading opens at sell-out"}</button>
      </section>
    );
  }
  return (
    <section className="action trade" aria-labelledby="trade-h">
      <div className="section-head" style={{ paddingBottom: 0 }}>
        <h2 id="trade-h">Trade</h2>
        <div className="seg" role="group" aria-label="Buy or sell">
          <button type="button" aria-pressed={side === "buy"} disabled={disabled} onClick={() => switchSide("buy")}>Buy</button>
          <button type="button" aria-pressed={side === "sell"} disabled={disabled} onClick={() => switchSide("sell")}>Sell</button>
        </div>
      </div>

      {p.state === "before" && <p className="notice small" role="note">Trading opens automatically when this launch sells out.</p>}
      {p.state === "pending" && <p className="notice small" role="note">Trading opens once graduation completes.</p>}

      <form onSubmit={(e) => e.preventDefault()} className="stack-s">
        <label className="field">
          <span className="small">{side === "buy" ? "You pay (TAC)" : `You sell (${p.symbol})`}</span>
          <input className="num" inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} disabled={disabled}
            onChange={(e) => { setAmount(e.target.value); setConfirmed(false); }} aria-describedby="trade-quote" />
        </label>
        <div className="quick" role="group" aria-label={side === "buy" ? "Quick amounts" : "Share of your balance"}>
          {side === "buy" ? (
            <>
              {[1n, 5n, 10n].map((n) => <button key={n} type="button" className="chip" disabled={disabled} onClick={() => setPreset(n * E18)}>{`${n} TAC`}</button>)}
              <button type="button" className="chip" disabled={disabled || balIn === null} onClick={() => balIn !== null && setPreset(align(balIn).amount)}>Max</button>
            </>
          ) : (
            ([25, 50, 75, 100] as const).map((pct) => (
              <button key={pct} type="button" className="chip" disabled={disabled || balIn === null} onClick={() => balIn !== null && setPreset(sellAmount(balIn, pct))}>{`${pct}%`}</button>
            ))
          )}
        </div>
        {balances && <p className="xsmall mute">{preview ? "Example balance" : "Your balance"}: <span className="num">{tac(balances.tac)}</span> TAC · <span className="num">{tokens(balances.token)}</span> {p.symbol}</p>}

        <fieldset className="slip" disabled={disabled}>
          <legend className="small">Slippage tolerance</legend>
          <div className="quick">
            {SLIPPAGE.presetsBps.map((b) => (
              <button key={b} type="button" className="chip" aria-pressed={slip === b && !customSlip} onClick={() => { setSlip(b); setCustomSlip(""); }}>{`${b / 100}%`}</button>
            ))}
            <label className="chip-input">
              <span className="sr-only">Custom slippage, percent, up to 20</span>
              <input className="num" inputMode="decimal" placeholder="Custom %" value={customSlip} onChange={(e) => {
                setCustomSlip(e.target.value);
                const b = parseSlippage(e.target.value);
                if (b !== null) setSlip(b);
              }} aria-invalid={customSlip !== "" && parseSlippage(customSlip) === null} />
            </label>
          </div>
          {customSlip !== "" && parseSlippage(customSlip) === null && <p className="xsmall msg err" role="alert">Enter a slippage above 0 and at most 20%.</p>}
        </fieldset>

        <dl className="rows small" id="trade-quote" aria-live="polite">
          <div><dt>You receive about</dt><dd className="num">{q ? `${fmt(q.amountOut, outSym)} ${outSym}` : "—"}</dd></div>
          <div><dt>Price per {p.symbol}</dt><dd className="num">{q ? `${perToken(q, side)} TAC` : reserves ? `${spot(reserves)} TAC` : "—"}</dd></div>
          <div><dt>Price impact</dt><dd className={`num impact-${level}`}>{q ? pctFromPpm(q.impactPpm) : "—"}</dd></div>
          <div><dt>Minimum received, after {slip / 100}% slippage</dt><dd className="num">{q ? `${fmt(q.minOut, outSym)} ${outSym}` : "—"}</dd></div>
          <div><dt>Pool depth</dt><dd className="num">{reserves ? `${tac(reserves.tac)} TAC + ${tokens(reserves.token)} ${p.symbol}` : "—"}</dd></div>
          <div><dt>Pool fee (Tacit&apos;s AMM)</dt><dd className="num">{reserves ? `${(reserves.feeBps / 100).toFixed(2)}%` : "—"}</dd></div>
        </dl>
        <p className="xsmall">TacForge takes 0% on trades; only Tacit&apos;s AMM pool fee applies.</p>

        {quote.err && <p className="msg err small" role="alert">{quote.err}</p>}
        {q && q.dust > 0n && <p className="xsmall mute">Tacit&apos;s AMM trades in steps of 0.00000001; the last {q.dust.toString()} wei stay in your wallet.</p>}
        {level === "amber" && <p className="impact-note warn small" role="status"><strong>High price impact: {pctFromPpm(q!.impactPpm)}.</strong> This pool is thin; this trade moves the price more than {Number(IMPACT.amberPpm) / 10_000}%.</p>}
        {level === "red" && (
          <div className="impact-note danger small" role="alert">
            <p><strong>Very high price impact: {pctFromPpm(q!.impactPpm)}.</strong> You would move the price more than {Number(IMPACT.redPpm) / 10_000}% and get much less than the current price. Consider a smaller amount.</p>
            <label className="check-row"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I understand and accept this price impact</label>
          </div>
        )}
        {overBalance && <p className="msg err small" role="alert">That&apos;s more than your balance.</p>}

        {preview ? <SoonButton label={`Swap ${inSym} for ${outSym}`} block /> : !enabled ? (
          <button type="button" className="btn block" disabled>{p.state === "pending" ? "Trading opens after graduation" : "Trading opens at sell-out"}</button>
        ) : !account ? (
          <button type="button" className="btn block" onClick={() => connect().catch(() => {})}>Connect wallet to trade</button>
        ) : needsApproval ? (
          <button type="button" className="btn block" disabled={busy || !q || overBalance} onClick={approve}>{`Approve ${q ? fmt(q.amountIn, inSym) : ""} ${inSym}`}</button>
        ) : (
          <button type="button" className="btn block" disabled={busy || !q || overBalance || blockedByImpact} onClick={swap}>{`Swap ${inSym} for ${outSym}`}</button>
        )}
        {needsApproval && <p className="xsmall mute">Step 1 of 2: approve exactly this amount for Tacit&apos;s AMM (never unlimited), then swap.</p>}
        {step.message && <p role={step.phase === "error" ? "alert" : "status"} className={`msg small${step.phase === "error" ? " err" : ""}`}>{step.message}</p>}
        {step.hash && (
          <p className="xsmall mono">Transaction {cfg.explorer ? <a href={`${cfg.explorer}/tx/${step.hash}`}>{step.hash.slice(0, 10)}…{step.hash.slice(-6)} on Etherscan</a> : step.hash}</p>
        )}
      </form>
      <p className="xsmall mute">Public swap on Tacit&apos;s AMM: the trade and your address are visible on-chain. Your wallet sends it straight to Tacit; TacForge holds no funds.</p>
      {p.experimentalPrivate && (
        <p className="small"><span className="label">Experimental</span><br />Swap privately from a Tacit note: <a href={p.tacitAppUrl}>continue in Tacit&apos;s app</a>. Not yet proven end to end on mainnet.</p>
      )}
    </section>
  );
}

const fmt = (v: bigint, sym: string) => (sym === "TAC" ? tac(v, 4) : tokens(v, 2));
/** A plain decimal string for the input box (no grouping). */
function fmtInput(v: bigint): string {
  const whole = v / E18, frac = (v % E18).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}
/** TAC per token, 8 significant decimals, from the quote's average execution price. */
function perToken(q: Quote, side: "buy" | "sell"): string {
  const tacPerTokenE18 = side === "buy" ? (q.amountIn * E18) / q.amountOut : (q.amountOut * E18) / q.amountIn;
  return tac(tacPerTokenE18, 8);
}
const spot = (r: Reserves) => tac((r.tac * E18) / r.token, 8);
