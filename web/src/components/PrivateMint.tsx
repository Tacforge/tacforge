"use client";
import { useState } from "react";
import { decodeAbiParameters, type Address } from "viem";
import { tac } from "@/lib/format";
import { escrowCall, mintRecipe, recipeJson, recipeTotal } from "@/lib/private";
import { useWallet } from "./Wallet";

const TIP = 15n * 10n ** 17n; // 1.5 TAC: covers the activator's gas at normal prices (docs/OPERATIONS.md)

/** EXPERIMENTAL. Prepares a private mint and hands the private step to Tacit's app. Shown only behind the flag. */
export function PrivateMint({ mint, price, fee, activator, tacitAppUrl }: { mint: string; price: string; fee: string; activator: string; tacitAppUrl: string }) {
  const { account, connect, reader, cfg } = useWallet();
  const [out, setOut] = useState<{ escrow: string; total: bigint } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const prepare = async () => {
    setErr(null);
    try {
      const to = account ?? (await connect());
      const block = await reader.getBlock();
      const recipe = mintRecipe({ mint: mint as Address, to, price: BigInt(price), fee: BigInt(fee), activator: activator as Address, tip: TIP, deadline: block.timestamp + 3600n, nonce: BigInt(Date.now()) });
      const call = escrowCall(cfg.chainId, recipe);
      const res = await reader.call({ to: call.to, data: call.data });
      const [escrow] = decodeAbiParameters([{ type: "address" }], res.data!);
      if (!cfg.activatorServiceUrl) throw new Error("The activator service isn't configured.");
      const r = await fetch(`${cfg.activatorServiceUrl}/v1/exits`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipe: recipeJson(recipe) }) });
      if (!r.ok) throw new Error("The activator service refused this mint.");
      setOut({ escrow, total: recipeTotal(recipe) });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="stack-xs small">
      <p><span className="label">Experimental</span></p>
      <p>Mint privately from a Tacit note. Not yet proven end to end on mainnet.</p>
      {!out ? (
        <button type="button" className="btn secondary" onClick={prepare}>Prepare a private mint</button>
      ) : (
        <p>Now exit <span className="num">{tac(out.total)}</span> TAC privately to <code>{out.escrow}</code> in <a href={tacitAppUrl}>Tacit&apos;s app</a>. That covers the mint, its fee and a <span className="num">{tac(TIP)}</span> TAC tip to the activator; anything left over comes back to you.</p>
      )}
      {err && <p role="alert" className="msg err">{err}</p>}
    </div>
  );
}
