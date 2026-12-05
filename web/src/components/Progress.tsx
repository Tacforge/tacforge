"use client";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { tacForgeMintAbi } from "@/lib/abis";
import { useWallet } from "./Wallet";

/**
 * Mint progress. The fill grows into place on first paint (200ms), and while a launch is live the count is re-read from
 * the chain every 12 seconds, so new mints tick in without a reload. Ember only while live; ink when complete; muted
 * when the launch failed. The accessible value is always the real count.
 */
export function Progress({ minted, total = 1050, tone, label, mint, thin = false, showCount = false }: {
  minted: number; total?: number; tone: "live" | "done" | "off"; label: string; mint?: string; thin?: boolean; showCount?: boolean;
}) {
  const { reader, cfg } = useWallet();
  // The latest polled count; until the first poll, the server's value.
  const [polled, setPolled] = useState<number | null>(null);
  const n = Math.max(polled ?? 0, minted);
  const [shown, setShown] = useState(0);
  const first = useRef(true);

  // Live: poll the launch's mint count (never in preview, where nothing is on chain).
  useEffect(() => {
    if (tone !== "live" || !mint || cfg.preview) return;
    const id = setInterval(() => {
      reader.readContract({ address: mint as Address, abi: tacForgeMintAbi, functionName: "minted" }).then((v) => setPolled(Number(v)), () => {});
    }, 12_000);
    return () => clearInterval(id);
  }, [tone, mint, cfg.preview, reader]);

  // Grow from the previous value (from 0 on first paint) over 200ms; instant when reduced motion is on.
  useEffect(() => {
    const from = first.current ? 0 : shown;
    first.current = false;
    let raf = 0;
    if (!window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      raf = requestAnimationFrame(() => setShown(n));
      return () => cancelAnimationFrame(raf);
    }
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 200);
      setShown(Math.round(from + (n - from) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps -- animates from the last shown value

  const cls = `progress${thin ? " thin" : ""}${tone === "done" ? " done" : tone === "off" ? " off" : ""}`;
  const bar = (
      <div className={cls} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n} aria-valuetext={`${n} of ${total} mints`}>
        <span style={{ transform: `scaleX(${shown / total})` }} />
      </div>
  );
  if (!showCount) return bar;
  return (
    <div className="stack-xs">
      <p className="progress-line">
        <span><span className="fig big-num" aria-hidden="true">{shown.toLocaleString("en-US")}</span> <span className="mute">of {total.toLocaleString("en-US")} mints</span></span>
        <span className="fig mute">{((n / total) * 100).toFixed(1)}%</span>
      </p>
      {bar}
    </div>
  );
}

