import { createPublicClient, createWalletClient, http, defineChain, type Chain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import type { Config } from "./config.js";

export function chainFor(cfg: Pick<Config, "CHAIN_ID" | "RPC_URL">): Chain {
  if (cfg.CHAIN_ID === 1) return mainnet;
  return defineChain({
    id: cfg.CHAIN_ID,
    name: `chain-${cfg.CHAIN_ID}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [cfg.RPC_URL] } },
  });
}

export function publicClientFor(cfg: Pick<Config, "CHAIN_ID" | "RPC_URL">) {
  return createPublicClient({ chain: chainFor(cfg), transport: http(cfg.RPC_URL, { retryCount: 3 }) });
}

/** The bot wallet. Throws if no key is configured; the key itself is never returned or logged. */
export function walletClientFor(cfg: Config) {
  const key = cfg.botKey();
  if (!key) throw new Error("BOT_PRIVATE_KEY is not set");
  return createWalletClient({ account: privateKeyToAccount(key), chain: chainFor(cfg), transport: http(cfg.SUBMIT_RPC_URL ?? cfg.RPC_URL) });
}

/** Refuses to start if the RPC is on a different chain than configured (e.g. a mainnet key pointed at the wrong node). */
export async function assertChain(cfg: Pick<Config, "CHAIN_ID" | "RPC_URL">) {
  const id = await publicClientFor(cfg).getChainId();
  if (id !== cfg.CHAIN_ID) throw new Error(`RPC is on chain ${id}, configured for ${cfg.CHAIN_ID}`);
}
