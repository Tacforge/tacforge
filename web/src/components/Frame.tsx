import Link from "next/link";
import type { Head } from "@/lib/data";
import { RepoLink } from "@/components/RepoLink";
import { LINKS, type SiteConfig } from "@/lib/config";
import { Nav } from "./Nav";
import { WalletButton } from "./Wallet";
import { ThemeToggle } from "./ThemeToggle";
import { FaucetButton } from "./Faucet";
import { SEPOLIA_CHAIN_ID } from "@/lib/tacit";

export function Header() {
  return (
    <header className="site-header">
      <div className="wrap header-row">
        <Link href="/" className="wordmark" aria-label="TacForge, home">
          TacForge
        </Link>
        <Nav />
        <div className="header-wallet"><WalletButton /></div>
      </div>
    </header>
  );
}

/** Shown on every page whenever the site isn't reading live Ethereum mainnet. */
export function NetworkBanner({ head }: { head: Pick<Head, "live" | "chainId"> }) {
  if (head.chainId === SEPOLIA_CHAIN_ID) {
    return (
      <div className="test-banner" role="note" aria-label="Testnet notice">
        <div className="wrap">
          <span className="banner-tag" aria-hidden="true">SEPOLIA</span><strong>Testnet: tokens have no value</strong>
          <span> · TAC here is tTAC, a test token anyone can claim. Built on Tacit&apos;s contracts deployed to Sepolia.</span>
          <FaucetButton />
        </div>
      </div>
    );
  }
  if (head.live) return null;
  return (
    <div className="test-banner" role="note" aria-label="Test data notice">
      <div className="wrap">
        <span className="banner-tag" aria-hidden="true">LOCAL</span><strong>LOCAL TEST DATA</strong>
        <span> · chain {head.chainId}, not live Ethereum mainnet. Nothing here is real money.</span>
      </div>
    </div>
  );
}

export function NetworkBannerFallback() {
  return (
    <div className="test-banner" role="note" aria-label="Test data notice">
      <div className="wrap"><strong>Checking network…</strong></div>
    </div>
  );
}

const ADDR_ROWS: [keyof Pick<SiteConfig, "factory" | "treasury" | "activator">, string][] = [
  ["factory", "Factory"],
  ["treasury", "Treasury"],
  ["activator", "Activator"],
];

export function Footer({ cfg, owner, preview = false }: { cfg: Pick<SiteConfig, "factory" | "treasury" | "activator" | "explorer">; owner?: React.ReactNode; preview?: boolean }) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div className="stack-s">
          <p className="footer-claim">Built on Tacit. Community project, not an official Tacit product.</p>
          {owner}
        </div>
        <dl className="footer-addrs small">
          {ADDR_ROWS.map(([k, label]) => (
            <div key={k}>
              <dt className="mute">{label}</dt>
              <dd className="mono">
                {!preview && cfg[k] ? (cfg.explorer ? <a href={`${cfg.explorer}/address/${cfg[k]}`}>{cfg[k]}</a> : cfg[k]) : "not deployed"}
              </dd>
            </div>
          ))}
        </dl>
        <ul className="footer-links small">
          <li><RepoLink href={LINKS.github}>Source code on GitHub</RepoLink></li>
          <li>
            AI-reviewed (not a human audit):{" "}
            {LINKS.aiAudit && <><a href={LINKS.aiAudit}>AI audit</a>{" · "}</>}
            <RepoLink href={LINKS.security}>security notes</RepoLink>
          </li>
          <li><Link href="/risks">Risks</Link></li>
          <li><Link href="/faq">FAQ</Link></li>
          <li><a href={LINKS.tacitApp}>Tacit</a></li>
        </ul>
        <div className="footer-bottom xsmall mute">
          <span>0% to creators · 0% to the team · liquidity locked forever</span>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
