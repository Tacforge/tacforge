import { readTreasuryOwner } from "@/lib/data";
import { ownerLine, ownerWarning, type OwnerInfo } from "@/lib/owner";

/** The warning block, shown whenever the owner isn't a contract with a threshold of at least 2. */
export function OwnerWarning({ owner }: { owner: OwnerInfo }) {
  const w = ownerWarning(owner);
  if (!w) return null;
  return <p className="danger" role="alert"><strong>Warning.</strong> {w}</p>;
}

/** Treasury page rows: owner, threshold, and each signer, all read live. */
export function OwnerRows({ owner, link }: { owner: OwnerInfo; link: (a: string) => React.ReactNode }) {
  return (
    <>
      <div><dt>Owner</dt><dd className="mono">{link(owner.address)}</dd></div>
      <div><dt>Owner type</dt><dd className={owner.ok ? undefined : "accent"}>{ownerLine(owner)}</dd></div>
      {owner.kind === "safe" && (
        <div>
          <dt>Signers ({owner.threshold} needed)</dt>
          <dd><ul className="signers">{owner.owners.map((o) => <li key={o} className="mono">{link(o)}</li>)}</ul></dd>
        </div>
      )}
    </>
  );
}

/** Footer line: the same live proof in one sentence. */
export async function FooterOwner() {
  const owner = await readTreasuryOwner().catch(() => null);
  if (!owner) return <p className="small mute">Treasury owner: not readable.</p>;
  return owner.ok
    ? <p className="small">Treasury owner: <span className="mono">{owner.address.slice(0, 6)}…{owner.address.slice(-4)}</span>, {ownerLine(owner)} (read live).</p>
    : <p className="small danger" role="alert"><strong>Warning.</strong> {ownerWarning(owner)}</p>;
}
