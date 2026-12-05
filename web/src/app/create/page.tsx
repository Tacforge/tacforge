import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateForm } from "@/components/CreateForm";
import { tacForgeFactoryAbi } from "@/lib/abis";
import { siteConfig } from "@/lib/config";
import { client, readLaunches } from "@/lib/data";

export const metadata: Metadata = { title: "Create a launch" };

async function LiveForm() {
  const cfg = siteConfig();
  const { launches } = await readLaunches();
  let fee = 20n * 10n ** 18n, max = 25n;
  if (cfg.factory) {
    const c = client(cfg);
    [fee, max] = await Promise.all([
      c.readContract({ address: cfg.factory, abi: tacForgeFactoryAbi, functionName: "LAUNCH_FEE" }),
      c.readContract({ address: cfg.factory, abi: tacForgeFactoryAbi, functionName: "MAX_LAUNCHES" }),
    ]);
  }
  return <CreateForm factory={cfg.factory} launchFee={fee.toString()} slotsLeft={Number(max) - launches.length} existingSymbols={launches.map((l) => l.symbol)} />;
}

export default function CreatePage() {
  return (
    <div className="stack">
      <div className="page-head">
        <div className="stack-xs">
          <h1>Create a launch</h1>
          <p className="mute">Every launch has the same rules: 1,050 mints of 10,000 tokens for 0.25 TAC each, a 7-day deadline, no creator allocation, and liquidity locked forever at graduation. You choose the name, ticker and image.</p>
        </div>
      </div>
      <Suspense fallback={<p className="mute" aria-busy="true">Reading the factory…</p>}>
        <LiveForm />
      </Suspense>
    </div>
  );
}
