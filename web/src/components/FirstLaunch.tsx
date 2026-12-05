import Link from "next/link";
import { readLaunches } from "@/lib/data";
import { PREVIEW } from "@/lib/prelaunch";
import { FIRST_LAUNCH, firstLaunchState } from "@/lib/first-launch";

/** "First launch" spot: $FORGE, announced before it exists, linked once it does. Same rules as every launch. */
export async function FirstLaunch() {
  const { launches } = await readLaunches();
  const s = firstLaunchState(launches, PREVIEW);
  if (s.kind === "hidden") return null;
  return (
    <section className="first-launch" aria-labelledby="first-h">
      <h2 id="first-h" className="eyebrow">First launch</h2>
      <p className="first-name">
        <span className="first-ticker">${FIRST_LAUNCH.symbol}</span> <span className="mute">{FIRST_LAUNCH.name}</span>
      </p>
      <p className="small mute">
        The factory&apos;s first token. Same 1,050 mints at 0.25 TAC, same locked pool, 0% to the team.
      </p>
      {s.kind === "live" ? (
        <Link href={`/launch/${s.launch.mint}`} className="btn ghost">Open $FORGE →</Link>
      ) : (
        <p className="xsmall mono mute">Not created yet. It appears here when it exists on-chain.</p>
      )}
    </section>
  );
}
