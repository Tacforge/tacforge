import type { Metadata } from "next";
import Link from "next/link";
import { RepoLink } from "@/components/RepoLink";
import { LINKS } from "@/lib/config";

export const metadata: Metadata = { title: "Risks" };

export default function RisksPage() {
  return (
    <div className="prose">
      <h1>Risks</h1>
      <p>Read these before you mint or trade. Only use amounts you can afford to lose. TacForge is built on Tacit; it is a community project, not an official Tacit product.</p>
      <ul className="dash">
        <li><strong>Tacit&apos;s audits were AI-assisted.</strong> Tacit&apos;s contracts were reviewed by AI models (GPT-5.5 Pro, Claude Opus and Claude Fable), not by a human audit firm. TacForge relies on those contracts. Tacit lists its reviews in its <a href={`${LINKS.tacitRepo}/tree/main/audit`}>audit folder</a>.</li>
        <li><strong>TacForge is AI-reviewed, not human-audited.</strong> Its contracts were reviewed by AI tools and by the team&apos;s own adversarial tests, not by a human audit firm. {LINKS.aiAudit && <><a href={LINKS.aiAudit}>Read the AI audit</a>. </>}The security notes, including the AI reviews, are in <RepoLink href={LINKS.security}>docs/SECURITY.md</RepoLink>.</li>
        <li><strong>Mints are public.</strong> Every mint is the same size, and its address, launch and time are visible on-chain. Using Tacit&apos;s private notes hides the payer, not the mint itself.</li>
        <li><strong>Graduation can fail.</strong> If Tacit&apos;s AMM refuses to create the pool at the sell-out (for example, if it is paused), the launch waits in &ldquo;graduation pending&rdquo;: your TAC stays in the launch contract, anyone can retry, and if it still hasn&apos;t graduated 7 days later every minter can refund in full. Until then your tokens stay locked.</li>
        <li><strong>Thin pools move fast.</strong> Each pool starts with 262.5 TAC. A trade of a few TAC moves the price noticeably; the trade panel shows the price impact and asks you to confirm anything above 15%.</li>
        <li><strong>Tacit can retire its pool.</strong> If that happens before a launch graduates, refunds open. If it happens after, the launch&apos;s locked liquidity stays in the retired pool, and TacForge has no way to move it.</li>
        <li><strong>Tokens can lose value.</strong> After graduation the price is set by trading. Nothing supports it at the mint price.</li>
        <li><strong>Graduation gas.</strong> The mint that graduates a launch costs about 380,000 more gas. The 2.625 TAC bounty (all the mint fees) covers it up to about 6.3 gwei; above that, the mint page warns you. Because being last pays more than the gas at normal prices, bots will race for the last mint; losing that race costs only gas.</li>
        <li><strong>Lookalike names.</strong> Anyone can create a launch. The site warns about names that imitate Tacit or other projects, but check the rug-check panel and the contract address before you mint.</li>
        <li><strong>Experimental features.</strong> Private minting and swapping (through Tacit&apos;s notes) and gasless transactions (through a relayer) are off until each has been proven end to end on mainnet with small amounts. When switched on, they are labelled &ldquo;Experimental&rdquo;.</li>
        <li><strong>Beta limit.</strong> The beta allows 25 launches in total. Slots are first come, first served.</li>
      </ul>
      <p className="small mute">How the contracts protect you: <Link href="/docs#guarantees">the guarantees</Link>. Answers to common questions: <Link href="/faq">FAQ</Link>.</p>
    </div>
  );
}
