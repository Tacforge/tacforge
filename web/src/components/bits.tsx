import type { LaunchStatus } from "@/lib/status";
import { STATUS_LABEL } from "@/lib/status";
import type { Check, RugCheck } from "@/lib/rugcheck";
import { rugSummary } from "@/lib/rugcheck";
import { int } from "@/lib/format";

export function StatusText({ status }: { status: LaunchStatus }) {
  return <span className={`status ${status}`}>{STATUS_LABEL[status]}</span>;
}

export function RugSummary({ rug, refundsOpen = false }: { rug: RugCheck; refundsOpen?: boolean }) {
  const s = rugSummary(rug, refundsOpen);
  return <span className={`check ${s.state}`}>{s.text}</span>;
}

/** The rug-check panel: each line is a live chain read at the stated block. */
export function RugCheckPanel({ rug, example = false, refundsOpen = false }: { rug: RugCheck; example?: boolean; refundsOpen?: boolean }) {
  return (
    <section aria-labelledby="rug-h" className="rug">
      <div className="section-head">
        <h2 id="rug-h" className="eyebrow">Rug check</h2>
        <span className="xsmall mute mono">{example ? "example values, not read from a chain" : <>read live at block {int(rug.block)}</>}</span>
      </div>
      {example && <p className="xsmall mute">Computed by the same code as on a real launch, from this example&apos;s preview numbers.</p>}
      <p className="small rug-summary"><RugSummary rug={rug} refundsOpen={refundsOpen} /></p>
      <ul className="rug-list">
        {rug.checks.map((c: Check) => (
          <li key={c.key}>
            <span className={`check ${c.state}`}>
              <span className="rug-label">{c.label}</span>
              {c.state === "pending" && <span className="mute small">pending, not a failure</span>}
            </span>
            <span className="sr-only">{c.state === "pass" ? "passed" : c.state === "fail" ? "failed" : "pending until graduation"}</span>
            <p className="small mute">{c.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
