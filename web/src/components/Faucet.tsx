"use client";
import { useState } from "react";
import { encodeFunctionData, parseAbi } from "viem";
import { TACIT } from "@/lib/tacit";
import { useWallet } from "./Wallet";

const faucetAbi = parseAbi(["function faucet()", "function lastFaucet(address) view returns (uint256)"]);

/** Sepolia only: 100 tTAC (no value) from the test token's public faucet, once an hour per wallet. */
export function FaucetButton() {
  const { wallet, reader, cfg } = useWallet();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (cfg.preview) return null;
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { account, client } = await wallet();
      const last = await reader.readContract({ address: TACIT.tac, abi: faucetAbi, functionName: "lastFaucet", args: [account] });
      const next = Number(last) + 3600;
      if (last !== 0n && Date.now() / 1000 < next) {
        setMsg(`One claim an hour. Next at ${new Date(next * 1000).toLocaleTimeString()}.`);
        return;
      }
      const data = encodeFunctionData({ abi: faucetAbi, functionName: "faucet" });
      const hash = await client.sendTransaction({ account, to: TACIT.tac, data, chain: client.chain });
      setMsg("Waiting for the block…");
      const r = await reader.waitForTransactionReceipt({ hash });
      setMsg(r.status === "success" ? "Sent 100 tTAC to your wallet." : "The faucet transaction failed.");
    } catch (e) {
      setMsg(e instanceof Error && /reject|denied/i.test(e.message) ? "Cancelled in your wallet." : e instanceof Error ? e.message.split("\n")[0] : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="faucet">
      <button type="button" className="btn secondary small-btn" onClick={run} disabled={busy}>{busy ? "Claiming…" : "Get 100 test tTAC"}</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </span>
  );
}
