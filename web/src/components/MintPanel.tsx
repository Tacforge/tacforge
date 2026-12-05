"use client";
import { MINTS, MINT_SIZE } from "@/lib/economics";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { erc20Abi, type Address } from "viem";
import { tac, tokens } from "@/lib/format";
import { mintTx, refundTx, TAC } from "@/lib/tx";
import { PrivateMint } from "./PrivateMint";
import { useWallet } from "./Wallet";
import { SoonButton } from "./SoonButton";
import { TxMessage, useTx } from "./useTx";

export type MintPanelProps = {
  mint: string; token: string; symbol: string; price: string; fee: string; minted: number;
  refundsOpen: boolean; refundsAvailable: boolean; minting: boolean;
  /** Why refunds are available: the deadline passed, or a sell-out failed to graduate for 7 days (G16). */
  graduationFailed?: boolean;
  gasCostTac: string; bounty: string; experimentalPrivate: boolean; tacitAppUrl: string; activator: string | null;
};

/** The action column on an ungraduated launch: mint while minting, refund once refunds are available. */
export function MintPanel(p: MintPanelProps) {
  const router = useRouter();
  const { account, reader, connect, cfg } = useWallet();
  const preview = cfg.preview;
  const price = BigInt(p.price), fee = BigInt(p.fee), cost = BigInt(p.gasCostTac), bounty = BigInt(p.bounty);
  const left = Number(MINTS) - p.minted;
  const mintT = useTx("mint");
  const refundT = useTx("refund");
  // Balances are stored with the account they belong to, so a switched or disconnected wallet never shows old numbers.
  const [read, setRead] = useState<{ account: string; tac: bigint; token: bigint } | null>(null);
  const bal = account && read?.account === account ? read : null;

  useEffect(() => {
    if (!account) return;
    let live = true;
    Promise.all([
      reader.readContract({ address: TAC, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
      reader.readContract({ address: p.token as Address, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    ]).then(([t, k]) => { if (live) setRead({ account, tac: t, token: k }); }, () => {});
    return () => { live = false; };
  }, [account, reader, p.token, mintT.state.phase, refundT.state.phase]);

  const gasSpike = p.minting && left <= 5 && cost > bounty;

  if (p.refundsAvailable) {
    const r = refundT;
    const amount = bal?.token ?? 0n;
    const out = (amount * (price + fee)) / MINT_SIZE;
    return (
      <section className="action" aria-labelledby="act-h">
        <h2 id="act-h">Refunds are open</h2>
        <p className="small">{p.graduationFailed
          ? "This launch sold out, but its pool couldn't be created within 7 days."
          : "This launch didn't reach 1,050 mints before its deadline."} Every holder can return their tokens for the full price they paid, fee included: <span className="num">{tac(price + fee)}</span> TAC per 10,000 tokens.</p>
        {!p.refundsOpen && <p className="small mute">The first refund also opens refunds for everyone.</p>}
        {account && bal && (
          <dl className="rows small">
            <div><dt>You hold</dt><dd className="num">{tokens(amount)} {p.symbol}</dd></div>
            <div><dt>You get back</dt><dd className="num">{tac(out, 4)} TAC</dd></div>
          </dl>
        )}
        {preview ? <SoonButton label="Refund your tokens" block /> : <button type="button" className="btn block" disabled={r.busy || (!!account && amount === 0n)}
          onClick={() => {
          if (!account) return void connect().catch(() => {});
          const t = refundTx(p.mint as Address, p.token as Address, amount);
          r.run(t.approval, t.call, () => router.refresh());
        }}>
          {!account ? "Connect wallet to refund" : amount === 0n ? `You hold no ${p.symbol}` : `Refund ${tokens(amount)} ${p.symbol}`}
        </button>}
        <TxMessage state={r.state} />
      </section>
    );
  }

  if (!p.minting) return null;
  const tx = account ? mintTx(p.mint as Address, account, price, fee) : null;
  const short = !!bal && bal.tac < price + fee;
  return (
    <section className="action" aria-labelledby="act-h">
      <h2 id="act-h" className="sr-only">Mint</h2>
      <div className="price-line">
        <p className="big-num">Mint 10,000 {p.symbol} for <span className="num">{tac(price)}</span> TAC</p>
        <p className="small mute">Plus a <span className="num">{tac(fee)}</span> TAC fee (1%), which pays whoever sends the graduating mint, to cover its gas. Total <span className="num">{tac(price + fee)}</span> TAC.</p>
      </div>
      <p className="small">Tokens unlock at graduation. Until then they can&apos;t be moved or sold; if the launch misses its deadline you get the full <span className="num">{tac(price + fee)}</span> TAC back.</p>
      {gasSpike && (
        <p className="notice small" role="note">
          <strong>Gas is high right now.</strong> The mint that graduates this launch also pays about <span className="num">{tac(cost)}</span> TAC of extra gas to open the pool, more than the <span className="num">{tac(bounty)}</span> TAC bounty that covers it. Waiting for lower gas is safe.
        </p>
      )}
      {!gasSpike && p.minting && left <= 5 && (
        <p className="small mute">{left === 1 ? "The next mint graduates this launch." : `${left} mints left.`} The graduating mint pays about <span className="num">{tac(cost)}</span> TAC of extra gas and receives the <span className="num">{tac(bounty)}</span> TAC bounty.</p>
      )}
      {preview ? <SoonButton label={`Mint 10,000 ${p.symbol}`} block /> : (
        <button type="button" className="btn block" disabled={mintT.busy || short}
          onClick={() => (tx ? mintT.run(tx.approval, tx.call, () => router.refresh()) : connect().catch(() => {}))}>
          {short ? "Not enough TAC" : `Mint 10,000 ${p.symbol}`}
        </button>
      )}
      {!account && !preview && <p className="xsmall mute">You&apos;ll be asked to connect a wallet first.</p>}
      {account && bal && <p className="xsmall mute">Your balance: <span className="num">{tac(bal.tac)}</span> TAC · <span className="num">{tokens(bal.token)}</span> {p.symbol}</p>}
      <TxMessage state={mintT.state} />
      {p.experimentalPrivate && p.activator && <PrivateMint mint={p.mint} price={p.price} fee={p.fee} activator={p.activator} tacitAppUrl={p.tacitAppUrl} />}
    </section>
  );
}
