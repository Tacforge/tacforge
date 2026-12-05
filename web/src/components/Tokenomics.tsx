import { MintCalculator } from "./MintCalculator";

/** The 21M split and the mint calculator, on How it works. */
export function Tokenomics() {
  return (
    <section aria-labelledby="tokenomics" className="stack-s">
      <h2 id="tokenomics">Tokenomics</h2>
      <p>Every launch has the same numbers. 21,000,000 tokens exist from the start, all held by the launch contract. Half are sold in mints; the other half, with every TAC of mint price raised, becomes the token&apos;s pool on Tacit&apos;s AMM, locked forever.</p>
      <figure className="split" aria-labelledby="split-cap">
        <div className="split-bar" aria-hidden="true">
          <span className="split-a"><span className="split-tag">50% minted</span></span>
          <span className="split-b"><span className="split-tag">50% locked pool</span></span>
        </div>
        <dl className="split-legend small">
          <div>
            <dt><span className="sw sw-a" aria-hidden="true" />Minted: 10,500,000 (50%)</dt>
            <dd className="mute">1,050 mints of 10,000 tokens, 0.25 TAC each. Anyone can mint; the creator and the team get none.</dd>
          </div>
          <div>
            <dt><span className="sw sw-b" aria-hidden="true" />Reserved for the pool: 10,500,000 (50%)</dt>
            <dd className="mute">Paired with all 262.5 TAC raised at graduation. The pool opens at exactly the mint price, and its liquidity can never be withdrawn.</dd>
          </div>
        </dl>
        <figcaption id="split-cap" className="xsmall mute">How the 21,000,000 supply of every TacForge token is split.</figcaption>
      </figure>
      <h3>Mint calculator</h3>
      <MintCalculator />
    </section>
  );
}
