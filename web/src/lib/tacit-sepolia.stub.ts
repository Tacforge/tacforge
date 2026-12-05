import type { Address, Hex } from "viem";

/** What a mainnet build gets instead of tacit-sepolia.ts: no Sepolia addresses at all (see that file). */
export const TACIT_SEPOLIA: Record<"pool" | "publicAmm" | "router" | "tac" | "tacAssetId" | "ethAssetId", Address | Hex> | null = null;
export const SEPOLIA_SHORT_WINDOW_FACTORY: Address | null = null;
