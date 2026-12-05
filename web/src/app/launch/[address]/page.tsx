import type { Metadata } from "next";
import Link from "next/link";
import { TEST_LAUNCH_LABEL } from "@/lib/team";
import { SHORT_WINDOW_LABEL } from "@/lib/tacit";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isAddress, getAddress } from "viem";
import { RugCheckPanel, StatusText } from "@/components/bits";
import { Countdown } from "@/components/Countdown";
import { MintPanel } from "@/components/MintPanel";
import { TradePanel, type TradeState } from "@/components/TradePanel";
import { PriceChart } from "@/components/PriceChart";
import { Progress } from "@/components/Progress";
import { BlockSkeleton, ScreenSkeleton } from "@/components/Skeletons";
import { EXAMPLE_LABEL } from "@/lib/preview";
import { LINKS, siteConfig } from "@/lib/config";
import { graduationGas, readLaunch, readMintHistory, readPriceHistory, type Launch } from "@/lib/data";
import { duration, int, shortAddr, tac, tokens } from "@/lib/format";
import { GRADUATION_RETRY_WINDOW, refundsAvailable, toneFor } from "@/lib/status";
import { MINT_SIZE, MINTS } from "@/lib/economics";

export const metadata: Metadata = { title: "Launch" };

export default function LaunchPage({ params }: { params: Promise<{ address: string }> }) {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <LaunchView params={params} />
    </Suspense>
  );
}

/** A trading screen: market (or mint progress) left, the action right, rug check and history below. Mobile: action first. */
async function LaunchView({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isAddress(address)) notFound();
  const { head, launch: l } = await readLaunch(getAddress(address));
  if (!l) notFound();
  const cfg = siteConfig();
  const [gas, history] = await Promise.all([graduationGas(), l.graduated ? readPriceHistory(l).catch(() => []) : Promise.resolve([])]);
  const now = head.timestamp;
  const refunds = refundsAvailable(l.status);
  const tradeState: TradeState = l.graduated ? "trading" : l.status === "graduation-pending" ? "pending" : "before";

  return (
    <div className="screen">
      <header className="s-head stack-xs">
        <p className="xsmall"><Link href="/">← Launches</Link></p>
        <div className="launch-title">
          <h1>{l.symbol}</h1>
          <span className="display sym" style={{ fontSize: "var(--t-4)" }}>{l.name}</span>
          <StatusText status={l.status} />
          {l.example && <span className="pill example">Example</span>}
        </div>
        <p className="launch-meta">
          Created <span className="mono">{duration(now - l.createdAt)}</span> ago by <span className="mono" title={l.creator}>{shortAddr(l.creator)}</span>
        </p>
        {l.example && (
          <p className="example-note small" role="note"><strong>{EXAMPLE_LABEL}.</strong> It shows how this page works before TacForge is deployed; nothing here exists on any chain.</p>
        )}
        {l.shortWindow && (
          <p className="notice small"><strong>{SHORT_WINDOW_LABEL}.</strong> This launch comes from a separate Sepolia-only factory whose mint window is 30 minutes instead of 7 days, so refunds can be shown without waiting a week. Every other rule is the mainnet code.</p>
        )}
        {l.test && (
          <p className="notice small"><strong>{TEST_LAUNCH_LABEL}.</strong> It checks TacForge&apos;s contracts on mainnet with small amounts (see the launch checklist). It isn&apos;t a project; don&apos;t mint it expecting a market.</p>
        )}
      </header>

      <div className="s-main stack">
        {l.graduated ? <Market l={l} history={history} example={l.example} /> : <MintFacts l={l} now={now} />}
      </div>

      <aside className="s-side" aria-label="Actions">
        {!l.graduated && (
          <MintPanel
            mint={l.mint} token={l.token} symbol={l.symbol} price={l.price.toString()} fee={l.fee.toString()} minted={Number(l.minted)}
            refundsOpen={l.refunding} refundsAvailable={refunds} minting={l.status === "minting"} graduationFailed={l.status === "graduation-failed"}
            gasCostTac={gas.costTac.toString()} bounty={gas.bounty.toString()} experimentalPrivate={cfg.experimentalPrivate} tacitAppUrl={LINKS.tacitApp} activator={cfg.activator}
          />
        )}
        {l.status === "graduation-pending" && <PendingNote l={l} />}
        {/* During refunds the trade panel is hidden; the refund button is the only action. */}
        {!refunds && (
          <TradePanel
            state={tradeState} token={l.token} tokenAssetId={l.tokenAssetId} poolId={l.poolId} symbol={l.symbol}
            pool={l.pool ? { tacReserve: l.pool.tacReserve.toString(), tokenReserve: l.pool.tokenReserve.toString(), feeBps: l.pool.feeBps } : null}
            experimentalPrivate={cfg.experimentalPrivate} tacitAppUrl={LINKS.tacitApp}
          />
        )}
      </aside>

      <div className="s-below below-grid">
        <RugCheckPanel rug={l.rug} example={l.example} refundsOpen={refunds} />
        <div className="stack">
          <Suspense fallback={<BlockSkeleton label="Loading mint history" />}>
            <MintHistory l={l} now={now} explorer={cfg.explorer} />
          </Suspense>
          {l.graduated && <LockedLiquidity l={l} />}
          <Contracts l={l} explorer={cfg.explorer} />
        </div>
      </div>
    </div>
  );
}

/** G16: the sell-out's graduation reverted. Funds stay in escrow; anyone can retry; refunds open after 7 days. */
function PendingNote({ l }: { l: Launch }) {
  const until = new Date(Number(l.soldOutAt + GRADUATION_RETRY_WINDOW) * 1000).toISOString().slice(0, 16).replace("T", " ");
  return (
    <section className="action" aria-labelledby="pend-h">
      <h2 id="pend-h">Graduation pending</h2>
      <p className="small">This launch sold out, but creating its pool on Tacit&apos;s AMM failed. Every TAC paid in and the 10,500,000 reserved tokens are still held by the launch contract; no one can move them.</p>
      <p className="small">Anyone can retry graduation (<code>retryGraduation()</code> on the launch contract) until <span className="num">{until}</span> UTC, and whoever&apos;s retry succeeds receives the graduation bounty. If it hasn&apos;t graduated by then, every minter can refund in full.</p>
    </section>
  );
}

function MintFacts({ l, now }: { l: Launch; now: bigint }) {
  const ended = now > l.deadline && l.soldOutAt === 0n;
  return (
    <section aria-labelledby="mint-h" className="stack-s">
      <h2 id="mint-h" className="sr-only">Mint progress</h2>
      <Progress minted={Number(l.minted)} tone={toneFor(l.status)} label={`${l.symbol} mint progress`} mint={l.mint} showCount />
      <dl className="stats">
        <div><dt>Price per mint</dt><dd className="big">{tac(l.price)} TAC</dd></div>
        <div><dt>Mints left</dt><dd className="big">{int(MINTS - l.minted)}</dd></div>
        <div><dt>Time left</dt><dd className="big">{l.soldOutAt > 0n ? "Sold out" : ended ? "Ended" : <Countdown deadline={l.deadline.toString()} chainNow={now.toString()} />}</dd></div>
        <div><dt>Held for refunds</dt><dd className="big">{tac(l.escrowTac, 2)} TAC</dd></div>
      </dl>
      <dl className="rows small">
        <div><dt>Mint</dt><dd className="mono">{tac(l.price)} TAC + {tac(l.fee)} fee → 10,000 {l.symbol}</dd></div>
        <div><dt>Deadline</dt><dd className="mono">{new Date(Number(l.deadline) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</dd></div>
        <div><dt>At graduation</dt><dd>10,500,000 {l.symbol} and <span className="num">{tac(l.price * MINTS)}</span> TAC (the mint price; the fees are the graduation bounty) open a pool at exactly the mint price, locked forever</dd></div>
      </dl>
    </section>
  );
}

function Market({ l, history, example }: { l: Launch; history: Awaited<ReturnType<typeof readPriceHistory>>; example: boolean }) {
  const p = l.pool!;
  const lpLocked = l.rug.checks.find((c) => c.key === "liquidity")?.state === "pass";
  const perMint = p.tokenReserve === 0n ? 0n : (p.tacReserve * MINT_SIZE) / p.tokenReserve;
  const changeBps = l.price === 0n ? 0n : ((perMint - l.price) * 10_000n) / l.price;
  const pct = (bps: bigint) => `${bps < 0n ? "−" : bps > 0n ? "+" : ""}${(Number(bps < 0n ? -bps : bps) / 100).toFixed(2)}%`;
  return (
    <section aria-labelledby="tok-h" className="stack-s">
      <div className="section-head">
        <h2 id="tok-h">Pool</h2>
        <span className={`badge${lpLocked ? " ok" : ""}`}>{lpLocked ? "LP locked" : "LP lock not confirmed"}<span className="sr-only">{example ? ", from example values" : ", read from the chain"}</span></span>
      </div>
      <div className="price-head">
        <span className="xsmall mute">Price of 10,000 {l.symbol}</span>
        <span className="fig price">{tac(perMint, 4)} TAC</span>
        <span className={`fig small ${changeBps >= 0n ? "chg-up" : "chg-down"}`}>{pct(changeBps)} <span className="mute">vs the mint price, {tac(l.price)}</span></span>
      </div>
      <PriceChart points={history} mintPrice={l.price} symbol={l.symbol} />
      <dl className="stats">
        <div><dt>TAC in the pool</dt><dd>{tac(p.tacReserve, 2)}</dd></div>
        <div><dt>{l.symbol} in the pool</dt><dd>{tokens(p.tokenReserve)}</dd></div>
        <div><dt>Pool fee</dt><dd>{(p.feeBps / 100).toFixed(2)}%</dd></div>
        <div><dt>Locked share</dt><dd>{p.totalShares === 0n ? "—" : `${(Number((l.lpShares * 10_000n) / p.totalShares) / 100).toFixed(2)}%`}</dd></div>
      </dl>
      {!example && <p className="xsmall mute">Tacit&apos;s AMM emits no swap event, so this history is the pool&apos;s reserves read at each block where {l.symbol} moved into or out of Tacit&apos;s pool.</p>}
    </section>
  );
}

function LockedLiquidity({ l }: { l: Launch }) {
  const p = l.pool!;
  const lockedBps = p.totalShares === 0n ? 0n : (l.lpShares * 10_000n) / p.totalShares;
  return (
    <section aria-labelledby="lock-h" className="stack-s">
      <h2 id="lock-h" className="eyebrow">Locked liquidity</h2>
      <dl className="rows small">
        <div><dt>LP shares held by the launch contract</dt><dd className="mono">{int(l.lpShares)}</dd></div>
        <div><dt>Share of the pool</dt><dd className="mono">{(Number(lockedBps) / 100).toFixed(2)}%</dd></div>
        <div><dt>Can anyone withdraw it?</dt><dd>No. The launch contract has no function that removes liquidity, and no owner.</dd></div>
      </dl>
      <p className="xsmall mute">Pool <code>{l.poolId}</code> on Tacit&apos;s AMM. The remaining shares belong to people who added liquidity later.</p>
    </section>
  );
}

async function MintHistory({ l, now, explorer }: { l: Launch; now: bigint; explorer: string | null }) {
  const rows = await readMintHistory(l).catch(() => null);
  return (
    <section aria-labelledby="hist-h" className="stack-s">
      <div className="section-head">
        <h2 id="hist-h" className="eyebrow">Latest mints</h2>
        <span className="xsmall mute mono">{int(l.minted)} total</span>
      </div>
      {rows === null ? <p className="small mute">Couldn&apos;t read the mint history right now. Reload to try again.</p>
        : rows.length === 0 ? <div className="empty"><p className="small">No mints yet. The first one shows up here as soon as it lands.</p></div>
        : (
          <table className="history">
            <caption className="sr-only">The latest mints of {l.symbol}, newest first</caption>
            <thead><tr><th scope="col" className="xsmall mute">#</th><th scope="col" className="xsmall mute">To</th><th scope="col" className="n xsmall mute">When</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.n}>
                  <td className="n" style={{ textAlign: "left" }}>{int(BigInt(m.n))}</td>
                  <td className="mono">{explorer && m.tx ? <a href={`${explorer}/tx/${m.tx}`}>{shortAddr(m.to)}</a> : shortAddr(m.to)}</td>
                  <td className="n">{duration(now - BigInt(m.t))} ago</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </section>
  );
}

function Contracts({ l, explorer }: { l: Launch; explorer: string | null }) {
  const a = (x: string) => (explorer ? <a href={`${explorer}/address/${x}`}>{x}</a> : x);
  return (
    <section aria-labelledby="c-h" className="stack-s">
      <h2 id="c-h" className="eyebrow">Contracts</h2>
      <dl className="rows small stacked">
        <div><dt>Launch (mint and escrow)</dt><dd className="mono">{a(l.mint)}</dd></div>
        <div><dt>Token</dt><dd className="mono">{a(l.token)}</dd></div>
        <div><dt>Creator</dt><dd className="mono">{a(l.creator)}</dd></div>
      </dl>
    </section>
  );
}
