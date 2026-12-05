import "server-only";
import { getAddress, isAddress, type Address } from "viem";

/** Tacit contracts for the build's network (mainnet unless NEXT_PUBLIC_TACFORGE_CHAIN_ID is Sepolia): ./tacit.ts. */
export { TACIT } from "./tacit";
import { IS_SEPOLIA, SEPOLIA_CHAIN_ID, SEPOLIA_SHORT_WINDOW_FACTORY } from "./tacit";

export const LINKS = {
  github: "https://github.com/Tacforge/tacforge",
  security: "https://github.com/Tacforge/tacforge/blob/main/docs/SECURITY.md",
  /** Until an AI audit report URL is provided, the audit link points to docs/SECURITY.md (LINKS.security). */
  aiAudit: null as string | null,
  tacitApp: "https://tacit.finance",
  tacitRepo: "https://github.com/z0r0z/tacit",
} as const;

/** Team-run addresses (test launches, the relayer wallet) are fixed in code: see ./team.ts. */
export { teamFor, isTestLaunch, isBotWallet, TEST_LAUNCH_LABEL } from "./team";

export type SiteConfig = {
  network: "mainnet" | "sepolia" | "local";
  /** Sepolia only: the TESTNET-ONLY 30-minute factory, listed alongside the main one and labelled. */
  extraFactories: Address[];
  chainId: number;
  rpcUrl: string;
  factory: Address | null;
  treasury: Address | null;
  activator: Address | null;
  fromBlock: bigint;
  experimentalPrivate: boolean;
  experimentalGasless: boolean;
  relayerUrl: string | null;
  activatorServiceUrl: string | null;
  explorer: string | null;
};

const addr = (v: string | undefined): Address | null => (v && isAddress(v) ? getAddress(v) : null);

export function siteConfig(env: NodeJS.ProcessEnv = process.env): SiteConfig {
  const chainId = Number(env.TACFORGE_CHAIN_ID ?? 31337);
  const network = env.TACFORGE_NETWORK === "mainnet" ? "mainnet" : env.TACFORGE_NETWORK === "sepolia" && chainId === SEPOLIA_CHAIN_ID ? "sepolia" : "local";
  // The Tacit address set is fixed at build time (NEXT_PUBLIC_TACFORGE_CHAIN_ID). A mainnet site built with Sepolia's
  // addresses, or the reverse, refuses to start rather than show or sign against the wrong contracts.
  if ((network === "mainnet" || chainId === 1) && IS_SEPOLIA) throw new Error("Mainnet config with Sepolia Tacit addresses: unset NEXT_PUBLIC_TACFORGE_CHAIN_ID");
  if (network === "sepolia" && !IS_SEPOLIA) throw new Error("Sepolia config needs NEXT_PUBLIC_TACFORGE_CHAIN_ID=11155111 at build time");
  return {
    network,
    chainId,
    rpcUrl: env.TACFORGE_RPC_URL ?? "http://127.0.0.1:8545",
    factory: addr(env.TACFORGE_FACTORY),
    treasury: addr(env.TACFORGE_TREASURY),
    activator: addr(env.TACFORGE_ACTIVATOR),
    extraFactories: network === "sepolia" && SEPOLIA_SHORT_WINDOW_FACTORY ? [SEPOLIA_SHORT_WINDOW_FACTORY] : [],
    fromBlock: BigInt(env.TACFORGE_FROM_BLOCK ?? 0),
    // Off on mainnet in this release whatever the environment says: Tacit hasn't confirmed Q4/Q8 (docs/QUESTIONS-FOR-TACIT.md).
    experimentalPrivate: network === "local" && chainId !== 1 && env.TACFORGE_EXPERIMENTAL_PRIVATE === "1",
    experimentalGasless: network === "local" && chainId !== 1 && env.TACFORGE_EXPERIMENTAL_GASLESS === "1",
    relayerUrl: env.TACFORGE_RELAYER_URL || null,
    activatorServiceUrl: env.TACFORGE_ACTIVATOR_SERVICE_URL || null,
    explorer: network === "mainnet" && chainId === 1 ? "https://etherscan.io" : network === "sepolia" ? "https://sepolia.etherscan.io" : null,
  };
}

/** The public part handed to client components. */
export type ClientConfig = Pick<SiteConfig, "chainId" | "rpcUrl" | "factory" | "treasury" | "experimentalPrivate" | "experimentalGasless" | "relayerUrl" | "activatorServiceUrl" | "explorer"> & {
  live: boolean;
  /** PREVIEW=1: no wallet connects and nothing can be signed. */
  preview: boolean;
};
