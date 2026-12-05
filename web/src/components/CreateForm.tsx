"use client";
import { useMemo, useState } from "react";
import { MINT_PRICE, POOL_TAC_AT_GRADUATION } from "@/lib/economics";
import { useRouter } from "next/navigation";
import { type Address } from "viem";
import { tac } from "@/lib/format";
import { checkName, checkSymbol, RESERVED, skeleton } from "@/lib/lookalike";
import { createTx } from "@/lib/tx";
import { useWallet } from "./Wallet";
import { SoonButton } from "./SoonButton";
import { TxMessage, useTx } from "./useTx";

const bytes = (s: string) => new TextEncoder().encode(s).length;

export function validateImage(uri: string): string | null {
  const u = uri.trim();
  if (!u) return null;
  if (bytes(u) > 256) return "The link must be 256 bytes or shorter.";
  if (!/^(https:\/\/[^\s]+|ipfs:\/\/[a-zA-Z0-9]+[^\s]*)$/.test(u)) return "Use an https:// or ipfs:// link.";
  return null;
}

export function CreateForm({ factory, launchFee, slotsLeft, existingSymbols }: { factory: string | null; launchFee: string; slotsLeft: number; existingSymbols: string[] }) {
  const router = useRouter();
  const { account, connect, cfg } = useWallet();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [image, setImage] = useState("");
  const [ack, setAck] = useState(false);
  const t = useTx("create");
  const fee = BigInt(launchFee);

  const nameR = useMemo(() => checkName(name), [name]);
  const symR = useMemo(() => checkSymbol(symbol), [symbol]);
  const dupe = symbol && existingSymbols.some((s) => skeleton(s) === skeleton(symbol) && skeleton(symbol) !== "");
  const warnings = [...nameR.warnings, ...symR.warnings, ...(dupe ? [`A launch with a ticker that reads as "${symbol}" already exists.`] : [])];
  const blocked = [...nameR.blocked, ...symR.blocked];
  const priceWei = MINT_PRICE;
  const imgErr = validateImage(image);
  const nameErr = !name.trim() ? null : bytes(name) > 32 ? "At most 32 bytes." : null;
  const symErr = !symbol.trim() ? null : bytes(symbol) > 11 ? "At most 11 bytes." : null;
  const ready = !!factory && slotsLeft > 0 && name.trim() && symbol.trim() && !imgErr && !nameErr && !symErr && !blocked.length && (warnings.length === 0 || ack);

  const submit = () => {
    if (!account) return void connect().catch(() => {});
    if (!ready) return;
    const tx = createTx(factory as Address, fee, { name, symbol, metadataURI: image.trim() });
    t.run(tx.approval, tx.call, () => router.push("/"));
  };

  return (
    <div className="create-grid">
      <form className="create-form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        <div className="field">
          <label htmlFor="f-name">Name</label>
          <input id="f-name" value={name} onChange={(e) => { setName(e.target.value); setAck(false); }} maxLength={64} autoComplete="off" aria-invalid={!!nameErr || nameR.blocked.length > 0} aria-describedby="name-hint" />
          <span className="hint" id="name-hint">{nameErr ?? "Up to 32 characters. Shown on the board and in wallets."}</span>
        </div>
        <div className="field">
          <label htmlFor="f-sym">Ticker</label>
          <input id="f-sym" className="mono" value={symbol} onChange={(e) => { setSymbol(e.target.value); setAck(false); }} maxLength={22} autoComplete="off" autoCapitalize="characters" aria-invalid={!!symErr || symR.blocked.length > 0} aria-describedby="sym-hint" />
          <span className="hint" id="sym-hint">{symErr ?? "Up to 11 characters, for example MOTH."}</span>
        </div>
        <div className="field">
          <label htmlFor="f-img">Image link <span className="mute">(optional)</span></label>
          <input id="f-img" value={image} onChange={(e) => setImage(e.target.value)} inputMode="url" autoComplete="off" placeholder="ipfs://… or https://…" aria-invalid={!!imgErr} aria-describedby="img-hint" />
          <span className="hint" id="img-hint">{imgErr ?? "A link to an image you've already hosted. Stored on-chain as the token's metadata and can't be changed."}</span>
        </div>

        {(blocked.length > 0 || warnings.length > 0) && (
          <div className="warnlist" aria-live="polite">
            {blocked.map((b) => <p key={b} className="notice small" role="alert"><strong>{RESERVED}.</strong> {b}</p>)}
            {!blocked.length && warnings.map((w) => <p key={w} className="notice small"><strong>Check this name.</strong> {w}</p>)}
            {!blocked.length && warnings.length > 0 && (
              <label className="ack">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>I understand this name or ticker may be confused with another project, and I&apos;m not impersonating anyone.</span>
              </label>
            )}
          </div>
        )}
      </form>

      <aside className="action" aria-labelledby="cost-h">
        <h2 id="cost-h">What it costs</h2>
        <dl className="rows small">
          <div><dt>Launch fee, to the community treasury</dt><dd className="num">{tac(fee)} TAC</dd></div>
          <div><dt>Total you pay now</dt><dd className="num"><strong>{tac(fee)} TAC</strong> + gas</dd></div>
          <div><dt>Each mint, for everyone (fixed)</dt><dd className="num">{tac(priceWei)} + {tac(priceWei / 100n)} TAC</dd></div>
          <div><dt>Into the pool at graduation</dt><dd className="num">{tac(POOL_TAC_AT_GRADUATION)} TAC</dd></div>
          <div><dt>Creator allocation</dt><dd className="num">0</dd></div>
        </dl>
        <p className="xsmall mute">The launch fee isn&apos;t refunded if the launch fails. You get no tokens for creating; mint like anyone else. Gas for creating is about 2.9M (about <span className="num">0.0003</span> ETH at 0.11 gwei).</p>
        {cfg.preview ? (
          blocked.length > 0
            ? <button type="button" className="btn block" disabled>Reserved name or ticker</button>
            : <SoonButton label={`Create ${symbol.trim() || "launch"} for ${tac(fee)} TAC`} block />
        ) : (
          <button type="button" className="btn block" disabled={t.busy || blocked.length > 0 || (!!account && !ready)} onClick={submit}>
            {blocked.length > 0 ? "Reserved name or ticker" : !account ? "Connect wallet to create" : slotsLeft <= 0 ? "Beta is full" : `Create ${symbol.trim() || "launch"} for ${tac(fee)} TAC`}
          </button>
        )}
        <p className="xsmall mute">{slotsLeft} of 25 beta launch slots left.</p>
        <TxMessage state={t.state} />
      </aside>
    </div>
  );
}
