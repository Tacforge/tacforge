import type { Metadata } from "next";
import Link from "next/link";
import { RepoLink } from "@/components/RepoLink";
import { LINKS } from "@/lib/config";
import { Tokenomics } from "@/components/Tokenomics";

export const metadata: Metadata = { title: "How it works" };

const GUARANTEES: [string, string][] = [
  ["G1", "Every token has exactly 21,000,000 supply. Nobody can ever make more or burn any."],
  ["G2", "No presale, no team tokens, no creator tokens. The creator mints on the same terms as everyone."],
  ["G3", "Nobody has admin powers over a launch, its token or its pool: no owner, no upgrade, no off switch."],
  ["G4", "At most 1,050 mints, and the TAC held always covers every possible refund."],
  ["G5", "Graduation happens automatically in the 1,050th mint, once. The pool opens with 10,500,000 tokens and 262.5 TAC: exactly the mint price."],
  ["G6", "Liquidity added at graduation can never be withdrawn, by anyone."],
  ["G7", "The team controls only the community treasury, a multisig whose ownership can't be renounced."],
  ["G8", "Every mint is exactly 10,000 tokens, and one mint per launch per transaction."],
  ["G9", "The contracts are guarded against reentrancy and never trust tx.origin."],
  ["G10", "A launch's token can't enter Tacit's pool before graduation."],
  ["G11", "No TacForge contract can sign or authorise anything on anyone's behalf."],
  ["G12", "Gasless transactions can't be changed by the relayer, which can't take more than the fee you signed. You can cancel a signature."],
  ["G13", "If a launch fails, every minter gets back everything they paid, fee included."],
  ["G14", "Tokens can't be moved before graduation, except by minting and refunding. They unlock automatically, for good, at graduation."],
  ["G15", "Neither the creator nor the team gets any fee. The 1% mint fees (2.625 TAC per launch) are the graduation bounty: all of it goes to whoever sends the last mint, which pays the gas that opens the pool. The mint price goes into the pool. The only fee the community treasury receives is the 20 TAC launch fee."],
  ["G16", "A failed graduation can never trap funds. If the pool can't be created at the sell-out, the last mint still succeeds and anyone can retry graduation. If it still hasn't graduated 7 days later, every minter can refund in full. No owner or admin can ever move the TAC held for refunds or the tokens reserved for the pool."],
];

export default function DocsPage() {
  return (
    <div className="prose">
      <h1>How a fair mint works</h1>
      <p>TacForge is a launchpad built on <a href={LINKS.tacitRepo}>Tacit</a>. It is a community project, not an official Tacit product.</p>
      <ol className="g">
        <li><span className="num mute">1</span><span>Anyone creates a launch for a 20 TAC fee: a name, a ticker and an image. Every launch has the same price: 0.25 TAC per mint. The token is created with all 21,000,000 tokens held by the launch contract. The creator gets none.</span></li>
        <li><span className="num mute">2</span><span>For 7 days, anyone can mint 10,000 tokens for 0.25 TAC, plus a 1% fee (0.0025 TAC). There are 1,050 mints: half the supply. The TAC paid stays in the launch contract.</span></li>
        <li><span className="num mute">3</span><span>The 1,050th mint graduates the launch. The 262.5 TAC of mint price and the other half of the supply open a pool on Tacit&apos;s AMM: 262.5 TAC against 10,500,000 tokens, exactly the mint price. All the fees (2.625 TAC) go to whoever sends that last mint, which pays the graduation gas. That liquidity is locked forever, and the tokens unlock for trading.</span></li>
        <li><span className="num mute">4</span><span>If 1,050 mints don&apos;t happen within 7 days, the launch fails and every minter can return their tokens for the full amount they paid, fee included.</span></li>
      </ol>

      <h2 id="guarantees">Guarantees</h2>
      <p>Each one is enforced by the contracts and covered by tests. The rug-check panel on every launch reads the key ones live from the chain.</p>
      <ol className="g">
        {GUARANTEES.map(([g, text]) => <li key={g}><span className="num mute">{g}</span><span>{text}</span></li>)}
      </ol>

      <Tokenomics />

      <h2 id="risks">Risks</h2>
      <p>Read the <Link href="/risks">risks</Link> before you mint, and the <Link href="/faq">FAQ</Link> for what happens in each case.</p>
      <p className="small mute">Source code: <RepoLink href={LINKS.github}>GitHub</RepoLink>. Questions about Tacit itself belong with Tacit, at <a href={LINKS.tacitApp}>tacit.finance</a>. <Link href="/">Back to launches</Link>.</p>
    </div>
  );
}
