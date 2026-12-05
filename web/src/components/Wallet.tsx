"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, http, numberToHex, type Address, type EIP1193Provider } from "viem";
import type { ClientConfig } from "@/lib/config";
import { SoonButton } from "./SoonButton";

type WalletState = {
  cfg: ClientConfig;
  account: Address | null;
  walletChainId: number | null;
  hasWallet: boolean;
  connect: () => Promise<Address>;
  /** A wallet client on the site's chain (switches the wallet if needed). */
  wallet: () => Promise<{ account: Address; client: ReturnType<typeof createWalletClient> }>;
  reader: ReturnType<typeof createPublicClient>;
};

const Ctx = createContext<WalletState | null>(null);
export const useWallet = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
};

/** EIP-6963: wallets announce themselves; take the first, falling back to window.ethereum. */
function useProvider(): EIP1193Provider | null {
  const [p, setP] = useState<EIP1193Provider | null>(null);
  useEffect(() => {
    const onAnnounce = (e: Event) => setP((cur) => cur ?? ((e as CustomEvent).detail?.provider as EIP1193Provider) ?? null);
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => setP((cur) => cur ?? (window as Window & { ethereum?: EIP1193Provider }).ethereum ?? null), 300);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(t);
    };
  }, []);
  return p;
}

export function WalletProvider({ cfg, children }: { cfg: ClientConfig; children: ReactNode }) {
  const provider = useProvider();
  const [account, setAccount] = useState<Address | null>(null);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const chain = useMemo(
    () => defineChain({ id: cfg.chainId, name: cfg.chainId === 1 ? "Ethereum" : cfg.chainId === 11155111 ? "Sepolia" : `Local ${cfg.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [cfg.rpcUrl] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } }),
    [cfg.chainId, cfg.rpcUrl],
  );
  const reader = useMemo(() => createPublicClient({ chain, transport: http(cfg.rpcUrl) }), [chain, cfg.rpcUrl]);

  useEffect(() => {
    if (!provider || cfg.preview) return;
    const onAccounts = (a: readonly Address[]) => setAccount(a[0] ?? null);
    const onChain = (id: string) => setWalletChainId(Number(id));
    provider.request({ method: "eth_accounts" }).then(onAccounts).catch(() => {});
    provider.request({ method: "eth_chainId" }).then(onChain).catch(() => {});
    provider.on?.("accountsChanged", onAccounts);
    provider.on?.("chainChanged", onChain);
    return () => {
      provider.removeListener?.("accountsChanged", onAccounts);
      provider.removeListener?.("chainChanged", onChain);
    };
  }, [provider, cfg.preview]);

  const connect = useCallback(async () => {
    // Preview: no wallet is ever asked for anything, so nothing can be signed.
    if (cfg.preview) throw new Error("Opens at launch");
    if (!provider) throw new Error("No browser wallet found.");
    const [a] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
    if (!a) throw new Error("No account selected.");
    setAccount(a);
    return a;
  }, [provider, cfg.preview]);

  const wallet = useCallback(async () => {
    if (cfg.preview) throw new Error("Opens at launch");
    const a = account ?? (await connect());
    const current = Number(await provider!.request({ method: "eth_chainId" }));
    if (current !== cfg.chainId) {
      try {
        await provider!.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(cfg.chainId) }] });
      } catch {
        throw new Error(`Switch your wallet to chain ${cfg.chainId} to continue.`);
      }
    }
    return { account: a, client: createWalletClient({ account: a, chain, transport: custom(provider!) }) };
  }, [account, connect, provider, cfg.chainId, cfg.preview, chain]);

  const value = useMemo(() => ({ cfg, account, walletChainId, hasWallet: !!provider, connect, wallet, reader }), [cfg, account, walletChainId, provider, connect, wallet, reader]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function WalletButton() {
  const { account, connect, hasWallet, walletChainId, cfg } = useWallet();
  const [err, setErr] = useState<string | null>(null);
  if (cfg.preview) return <SoonButton label="Connect wallet" secondary />;
  if (account) {
    const wrong = walletChainId !== null && walletChainId !== cfg.chainId;
    return (
      <span className="small mono" title={account}>
        {account.slice(0, 6)}…{account.slice(-4)}
        {wrong && <span className="accent"> · wrong network</span>}
      </span>
    );
  }
  return (
    <span className="wallet-btn">
      <button className="btn secondary" type="button" onClick={() => connect().then(() => setErr(null), (e) => setErr(e.message))}>
        Connect wallet
      </button>
      {(err || !hasWallet) && err && <span role="status" className="xsmall mute">{err}</span>}
    </span>
  );
}
