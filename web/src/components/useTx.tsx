"use client";
import { useCallback, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { translateError, type ErrorContext } from "@/lib/errors";
import { approveCall, type Approval, type Call } from "@/lib/tx";
import { useWallet } from "./Wallet";

export type TxState = { phase: "idle" | "approving" | "confirming" | "done" | "error"; message: string | null; hash: string | null };

/**
 * Runs approve-if-needed then the call, simulating each first so a failing transaction never reaches the wallet.
 * Errors are translated to plain language for the given context.
 */
export function useTx(ctx: ErrorContext) {
  const { wallet, reader } = useWallet();
  const [state, setState] = useState<TxState>({ phase: "idle", message: null, hash: null });

  const run = useCallback(async (approval: Approval | null, call: Call, onDone?: () => void) => {
    try {
      const { account, client } = await wallet();
      if (approval && approval.amount > 0n) {
        const allowance = await reader.readContract({ address: approval.token, abi: erc20Abi, functionName: "allowance", args: [account, approval.spender] });
        if (allowance < approval.amount) {
          setState({ phase: "approving", message: "Approve in your wallet…", hash: null });
          const a = approveCall(approval);
          await reader.call({ account, to: a.to, data: a.data });
          const h = await client.sendTransaction({ account, to: a.to, data: a.data, chain: client.chain });
          await reader.waitForTransactionReceipt({ hash: h });
        }
      }
      setState({ phase: "confirming", message: "Confirm in your wallet…", hash: null });
      await reader.call({ account, to: call.to, data: call.data });
      const hash = await client.sendTransaction({ account, to: call.to, data: call.data, chain: client.chain });
      setState({ phase: "confirming", message: "Waiting for the block…", hash });
      const r = await reader.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("reverted");
      setState({ phase: "done", message: "Done.", hash });
      onDone?.();
    } catch (e) {
      setState({ phase: "error", message: translateError(e, ctx), hash: null });
    }
  }, [wallet, reader, ctx]);

  return { state, run, busy: state.phase === "approving" || state.phase === "confirming", reset: () => setState({ phase: "idle", message: null, hash: null }) };
}

export function TxMessage({ state }: { state: TxState }) {
  if (!state.message) return null;
  return <p role={state.phase === "error" ? "alert" : "status"} className={`msg${state.phase === "error" ? " err" : ""}`}>{state.message}</p>;
}

export const asAddress = (s: string) => s as Address;
