import Link from "next/link";
import { Suspense } from "react";
import { Board } from "@/components/Board";
import { readLaunches } from "@/lib/data";
import { toRow } from "@/lib/rows";
import { PRELAUNCH, PREVIEW } from "@/lib/prelaunch";
import { Prelaunch } from "@/components/Prelaunch";
import { EXAMPLE_LABEL } from "@/lib/preview";
import { BoardSkeleton } from "@/components/Skeletons";
import { FirstLaunch } from "@/components/FirstLaunch";

async function LiveBoard() {
  const { head, launches } = await readLaunches();
  if (launches.length === 0) {
    return (
      <div className="empty">
        <p>No launches yet. The first one appears here the moment it exists on-chain.</p>
        <Link href="/create" className="btn secondary">Create the first launch</Link>
      </div>
    );
  }
  return (
    <>
      {PREVIEW && <p className="example-note small" role="note"><strong>{EXAMPLE_LABEL}.</strong> A live mint, a graduated token and a refund, so you can see each state. None exists on any chain.</p>}
      <Board rows={launches.map((l) => toRow(l, head.timestamp))} />
      {!PREVIEW && <p className="xsmall mute mono" style={{ paddingTop: 8 }}>Read from chain at block {head.number.toLocaleString("en-US")}.</p>}
    </>
  );
}

const STEPS: [string, string, string][] = [
  ["01", "Mint", "10,000 tokens for 0.25 TAC. Same price for everyone, one mint per transaction."],
  ["02", "Sells out", "The 1,050th mint opens the pool with all 262.5 TAC and the other half of the supply."],
  ["03", "Trades automatically", "Liquidity is locked forever and trading starts. Miss the 7-day deadline and everyone is refunded."],
];

export default function Home() {
  if (PRELAUNCH) return <Prelaunch />;
  return (
    <div className="stack">
      <section className="hero" aria-labelledby="hero-h">
        <h1 id="hero-h">Fair launches on Tacit. <em className="serif">No presale, no team tokens, locked liquidity.</em></h1>
        <div className="hero-actions">
          <a href="#launches" className="btn">Explore launches</a>
          <Link href="/docs" className="btn secondary">How it works</Link>
        </div>
      </section>

      <Suspense fallback={null}>
        <FirstLaunch />
      </Suspense>

      <section id="launches" aria-labelledby="board-h" className="stack-s">
        <div className="section-head">
          <h2 id="board-h">Launches</h2>
          <Link href="/create" className="btn ghost">Create a launch →</Link>
        </div>
        <Suspense fallback={<BoardSkeleton />}>
          <LiveBoard />
        </Suspense>
      </section>

      <div className="stack">
        <section aria-labelledby="steps-h" className="stack-s">
          <h2 id="steps-h" className="eyebrow">How a launch works</h2>
          <ol className="steps">
            {STEPS.map(([n, t, d]) => (
              <li key={n}><span className="n">{n}</span><h3>{t}</h3><p className="small mute">{d}</p></li>
            ))}
          </ol>
        </section>
        <section aria-labelledby="nums-h" className="stack-s">
          <h2 id="nums-h" className="eyebrow">Every launch, the same numbers</h2>
          <dl className="stats six">
            <div><dt>Supply</dt><dd className="big">21M</dd></div>
            <div><dt>Minted / pool</dt><dd className="big">50/50</dd></div>
            <div><dt>To the team</dt><dd className="big">0%</dd></div>
            <div><dt>Per mint</dt><dd>0.25 TAC</dd></div>
            <div><dt>Mints</dt><dd>1,050</dd></div>
            <div><dt>Pool at sell-out</dt><dd>262.5 TAC</dd></div>
          </dl>
          <p className="xsmall mute"><Link href="/docs#tokenomics">Tokenomics and calculator</Link> · <Link href="/faq">FAQ</Link></p>
        </section>
      </div>
    </div>
  );
}
