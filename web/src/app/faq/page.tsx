import type { Metadata } from "next";
import Link from "next/link";
import { RepoLink } from "@/components/RepoLink";
import { LINKS } from "@/lib/config";

export const metadata: Metadata = { title: "FAQ" };

const QA: { id: string; q: string; a: React.ReactNode }[] = [
  {
    id: "half", q: "Why is only 50% of the supply minted?",
    a: <>Because the other half becomes the market. 10,500,000 tokens are sold in 1,050 mints; the other 10,500,000 are paired with all 262.5 TAC raised to open the token&apos;s pool on Tacit&apos;s AMM, at exactly the price minters paid. That pool is locked forever, so there is always liquidity to trade against, and no one (not the creator, not the team) holds a pile of tokens to dump.</>,
  },
  {
    id: "sellout", q: "What happens when a launch sells out?",
    a: <>The 1,050th mint graduates it, in the same transaction: it creates the pool on Tacit&apos;s AMM with 262.5 TAC and 10,500,000 tokens, locks the liquidity for good, unlocks the tokens for trading, and pays the 2.625 TAC graduation bounty to whoever sent that mint, to cover its extra gas. There is no manual step and nobody has to approve anything.</>,
  },
  {
    id: "nosellout", q: "What if it doesn't sell out?",
    a: <>Each launch has 7 days. If it hasn&apos;t reached 1,050 mints by then, refunds open and every holder can return their tokens for the full amount they paid: 0.2525 TAC per 10,000 tokens, fee included. The TAC is held by the launch contract the whole time, and the contracts guarantee it always covers every refund.</>,
  },
  {
    id: "gradfail", q: "What if graduation fails?",
    a: <>It shouldn&apos;t, but the contracts plan for it. If Tacit&apos;s AMM refuses to create the pool (for example, if it&apos;s paused), the last mint still goes through and the launch shows &ldquo;Graduation pending&rdquo;. Nothing moves: the TAC and the reserved tokens stay in the launch contract and the tokens stay locked. Anyone can retry graduation, and whoever&apos;s retry succeeds gets the bounty. If it still hasn&apos;t graduated 7 days after selling out, refunds open for every minter in full, through the same refund as a launch that didn&apos;t sell out. No owner, treasury or admin can ever move those funds.</>,
  },
  {
    id: "fees", q: "Where do the fees go?",
    a: <>There are two. The 1% mint fee (0.0025 TAC a mint, 2.625 TAC per launch) is the graduation bounty: all of it pays whoever sends the graduating mint, which costs about 400,000 extra gas. The 20 TAC launch fee goes to the <Link href="/treasury">community treasury</Link>, a 2-of-3 multisig that pays for gas, hosting, a bug bounty and future audits. The mint price itself goes into the token&apos;s pool. TacForge takes nothing from trades; only Tacit&apos;s pool fee applies, and it goes to the pool&apos;s liquidity.</>,
  },
  {
    id: "zero", q: "Does the creator or the team get anything?",
    a: <>No. 0% to creators and 0% to the team. A creator pays the 20 TAC launch fee and gets no tokens for it; they mint on the same terms as everyone. The team gets no tokens and no share of any fee. The treasury&apos;s balance and every payment in and out are on the <Link href="/treasury">Treasury page</Link>.</>,
  },
  {
    id: "audit", q: "Has it been audited?",
    a: <>Not by a human audit firm. TacForge&apos;s contracts are AI-reviewed: they were checked by AI tools and by the team&apos;s own adversarial tests (including mainnet-fork tests against Tacit&apos;s real contracts), and the results are published in the <RepoLink href={LINKS.security}>security notes</RepoLink>. Tacit&apos;s own contracts, which TacForge relies on, were also reviewed by AI models rather than a human firm. That is a real risk; read the <Link href="/risks">risks</Link> and only use amounts you can afford to lose.</>,
  },
  {
    id: "official", q: "Is this made by Tacit?",
    a: <>No. TacForge is built on Tacit. It is a community project, not an official Tacit product. Questions about Tacit itself belong with Tacit at <a href={LINKS.tacitApp}>tacit.finance</a>.</>,
  },
];

export default function FaqPage() {
  return (
    <div className="prose">
      <h1>FAQ</h1>
      <nav aria-label="Questions">
        <ul className="dash small">{QA.map((x) => <li key={x.id}><a href={`#${x.id}`}>{x.q}</a></li>)}</ul>
      </nav>
      {QA.map((x) => (
        <section key={x.id} aria-labelledby={x.id}>
          <h2 id={x.id}>{x.q}</h2>
          <p>{x.a}</p>
        </section>
      ))}
      <p className="small mute">More detail: <Link href="/docs">How it works</Link> · <Link href="/risks">Risks</Link></p>
    </div>
  );
}
