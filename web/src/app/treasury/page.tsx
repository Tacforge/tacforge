import type { Metadata } from "next";
import { Suspense } from "react";
import { siteConfig } from "@/lib/config";
import { OwnerRows, OwnerWarning } from "@/components/OwnerProof";
import { readPreviewSafe, readTreasury, readTreasuryOwner } from "@/lib/data";
import { PREVIEW, TREASURY_SAFE } from "@/lib/prelaunch";
import { int, shortAddr, tac } from "@/lib/format";

export const metadata: Metadata = { title: "Treasury" };

/** Preview: the Treasury contract isn't deployed. Show the Safe that will own it, read live from Ethereum mainnet. */
async function PreviewSafe() {
  const s = await readPreviewSafe().catch(() => null);
  const es = (a: string, text = a) => <a href={`https://etherscan.io/address/${a}`}>{text}</a>;
  return (
    <section aria-labelledby="safe-h" className="stack-s">
      <h2 id="safe-h">The multisig that will own the Treasury</h2>
      <p className="small mute">The Treasury contract isn&apos;t deployed yet. When it is, it will be owned by this Safe on Ethereum mainnet, read live below. The Safe can only ever spend the Treasury&apos;s own balance (the 20 TAC launch fees), never a launch&apos;s TAC or tokens.</p>
      {!s ? <p className="small">Couldn&apos;t read the Safe from mainnet right now. It is {es(TREASURY_SAFE)} on Etherscan.</p> : (
        <>
          <OwnerWarning owner={s.owner} />
          <dl className="rows">
            <div><dt>Safe</dt><dd className="mono">{es(TREASURY_SAFE)}</dd></div>
            <OwnerRows owner={s.owner} link={(a) => es(a)} />
            <div><dt>ETH balance</dt><dd className="num">{(Number(s.eth) / 1e18).toFixed(4)} ETH</dd></div>
            <div><dt>TAC balance</dt><dd className="num">{tac(s.tac)} TAC</dd></div>
          </dl>
          <p className="xsmall mute mono">Read from Ethereum mainnet at block {int(s.block)}. <a href={`https://etherscan.io/address/${TREASURY_SAFE}`}>View on Etherscan</a>.</p>
        </>
      )}
    </section>
  );
}

async function Ledger() {
  const [{ head, treasury: t }, owner] = await Promise.all([readTreasury(), readTreasuryOwner()]);
  const cfg = siteConfig();
  if (!t) return <p className="empty mute">The Treasury isn&apos;t deployed on this network yet.</p>;
  const link = (kind: "address" | "tx", v: string, text = v) => (cfg.explorer ? <a href={`${cfg.explorer}/${kind}/${v}`}>{text}</a> : text);
  const day = (ts: bigint) => new Date(Number(ts) * 1000).toISOString().slice(0, 10);
  return (
    <div className="stack">
      <section aria-labelledby="bal-h" className="stack-s">
        <h2 id="bal-h" className="sr-only">Balance</h2>
        {owner && <OwnerWarning owner={owner} />}
        <dl className="rows">
          <div><dt>Balance</dt><dd className="num big-num">{tac(t.balance)} TAC</dd></div>
          <div><dt>Received, all time</dt><dd className="num">{tac(t.received)} TAC</dd></div>
          <div><dt>Spent, all time</dt><dd className="num">{tac(t.spent)} TAC</dd></div>
          <div><dt>Treasury contract</dt><dd className="mono">{link("address", t.address)}</dd></div>
          {owner && <OwnerRows owner={owner} link={(a) => link("address", a)} />}
        </dl>
        <p className="xsmall mute mono">Read from chain at block {int(head.number)}.</p>
      </section>

      <section aria-labelledby="led-h" className="stack-s">
        <div className="section-head">
          <h2 id="led-h">Every fee in and every spend</h2>
          <span className="small mute">{t.entries.length} entries, newest first</span>
        </div>
        {t.entries.length === 0 ? <p className="empty mute">Nothing yet.</p> : (
          <table className="ledger">
            <caption className="sr-only">Treasury transactions, from TAC Transfer logs into the Treasury and the Treasury&apos;s Withdrawn events</caption>
            <thead>
              <tr><th scope="col">Date</th><th scope="col">What</th><th scope="col">From / to</th><th scope="col">Transaction</th><th scope="col" className="n">Amount</th></tr>
            </thead>
            <tbody>
              {t.entries.map((e) => (
                <tr key={`${e.tx}-${e.kind}-${e.counterparty}`}>
                  <td className="num">{day(e.timestamp)}</td>
                  <td>{e.label}</td>
                  <td className="mono addr" title={e.counterparty}>{link("address", e.counterparty, shortAddr(e.counterparty))}</td>
                  <td className="mono" title={e.tx}>{link("tx", e.tx, `${e.tx.slice(0, 10)}…`)}</td>
                  <td className="n">{e.kind === "spend" ? "−" : "+"}{tac(e.amount)} {e.token === "0xA1313eb9f3A445606D9583bcAc3ebeB56a858279" ? "TAC" : shortAddr(e.token)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export default function TreasuryPage() {
  return (
    <div className="stack">
      <div className="page-head">
        <div className="stack-s">
          <h1>Community treasury</h1>
          <p className="treasury-claim">0% to creators. 0% to the team.</p>
          <p className="mute">The Treasury receives one thing: the 20 TAC fee for creating a launch. It is one contract, controlled by a multisig, and it pays for relayer gas, hosting, a bug bounty and future audits. Mint fees never come here: they go into each token&apos;s own locked pool at graduation. Every TAC in and out is listed below, read from the chain.</p>
          <p className="mute">The gasless relayer and private-mint bot are switched off at launch. If they are turned on later, they charge their gas cost plus a 10% buffer; their wallet keeps only a small ETH balance for gas, and every week everything else it earned is sent here and listed as &ldquo;Relayer surplus&rdquo;. The team keeps none of it.</p>
        </div>
      </div>
      <Suspense fallback={<p className="mute" aria-busy="true">Reading the Treasury from chain…</p>}>
        {PREVIEW ? <PreviewSafe /> : <Ledger />}
      </Suspense>
    </div>
  );
}
