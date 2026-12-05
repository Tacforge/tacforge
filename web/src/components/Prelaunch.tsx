import { REPO_PUBLIC, REPO_URL, TREASURY_SAFE } from "@/lib/prelaunch";

const RULES: [string, string][] = [
  ["Fixed supply", "Every token has exactly 21,000,000, created once. No one can mint more."],
  ["Fair mint", "1,050 mints of 10,000 tokens, each for 0.25 TAC plus a 1% fee. Same price for everyone."],
  ["No presale", "Nobody gets tokens before the mint opens."],
  ["No team allocation", "The creator and the TacForge team get no tokens. They mint on the same terms as everyone."],
  ["Liquidity locked forever", "When the last mint lands, the other half of the supply and the TAC raised open a pool on Tacit's AMM. Nobody can ever withdraw it."],
  ["Full refund", "If a launch doesn't mint out within 7 days, every minter can get back everything they paid, fee included."],
];

/** The single pre-launch page. Static: no wallet, no chain reads. */
export function Prelaunch() {
  return (
    <div className="stack">
      <div className="stack-xs prelaunch-head">
        <h1>TacForge</h1>
        <p className="prelaunch-tagline">{"Fair launches on Tacit. Launches coming soon."}</p>
      </div>

      <section className="stack-s" aria-labelledby="rules">
        <h2 id="rules">The rules, for every launch</h2>
        <dl className="rows">
          {RULES.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className="stack-s" aria-labelledby="fees">
        <h2 id="fees">0% to creators. 0% to the team.</h2>
        <p className="mute">
          The 20 TAC fee for creating a launch goes to the community treasury, a multisig Safe that pays for hosting,
          relayer gas, a bug bounty and future audits. Mint fees pay whoever sends the last mint, which covers the gas
          that opens the pool.
        </p>
        <dl className="rows">
          <div>
            <dt>Treasury Safe</dt>
            <dd>
              <a className="mono" href={`https://etherscan.io/address/${TREASURY_SAFE}`} rel="noopener noreferrer" target="_blank">
                {TREASURY_SAFE}
              </a>
            </dd>
          </div>
          {REPO_PUBLIC && (
            <div><dt>Source code</dt><dd><a href={REPO_URL} rel="noopener noreferrer" target="_blank">GitHub</a></dd></div>
          )}
        </dl>
      </section>
    </div>
  );
}

export function PrelaunchFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="site-header">
        <div className="wrap header-row">
          <span className="wordmark">TacForge</span>
        </div>
      </header>
      <main id="main" className="wrap">{children}</main>
      <footer className="site-footer">
        <div className="wrap">
          <p className="footer-claim">Built on Tacit. Community project, not an official Tacit product.</p>
        </div>
      </footer>
    </>
  );
}
