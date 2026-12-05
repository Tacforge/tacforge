"use client";
import { useEffect, useState } from "react";
import { duration } from "@/lib/format";

/** Time left until `deadline`, ticking from chain time (`chainNow`), not the visitor's clock. */
export function Countdown({ deadline, chainNow }: { deadline: string; chainNow: string }) {
  const [left, setLeft] = useState(() => BigInt(deadline) - BigInt(chainNow));
  useEffect(() => {
    const start = Date.now();
    const base = BigInt(deadline) - BigInt(chainNow);
    const id = setInterval(() => setLeft(base - BigInt(Math.floor((Date.now() - start) / 1000))), 30_000);
    return () => clearInterval(id);
  }, [deadline, chainNow]);
  return <span className="num">{duration(left)}</span>;
}
