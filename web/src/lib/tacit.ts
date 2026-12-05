import type { Address, Hex } from "viem";
// Swapped for tacit-sepolia.stub.ts in mainnet builds (next.config.ts), so they contain no Sepolia address.
import { TACIT_SEPOLIA, SEPOLIA_SHORT_WINDOW_FACTORY } from "tacforge-sepolia-addresses";

export { TACIT_SEPOLIA, SEPOLIA_SHORT_WINDOW_FACTORY };

/**
 * Tacit's contracts per network. Mainnet: Tacit's own deployment (docs/AUDIT-BRIEF.md §4). Sepolia: in tacit-sepolia.ts.
 * Chosen at build time by NEXT_PUBLIC_TACFORGE_CHAIN_ID; anything other than 11155111 means mainnet.
 */
export const TACIT_MAINNET = {
  pool: "0x000000000Ed1eabD231Be41d93b719056F7febFC",
  publicAmm: "0x00000000E36C7EC997CC59DCda9E03673B448119",
  router: "0x000000005dA3E3B73726af3c774Deeb9472D4992",
  tac: "0xA1313eb9f3A445606D9583bcAc3ebeB56a858279",
  tacAssetId: "0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b",
  ethAssetId: "0x3cba71e1114af183cdeacc6b8457a474d17529fd28704480ca799d0d03126f34",
} as const satisfies Record<string, Address | Hex>;

export const SEPOLIA_CHAIN_ID = 11155111;
export const IS_SEPOLIA = process.env.NEXT_PUBLIC_TACFORGE_CHAIN_ID === String(SEPOLIA_CHAIN_ID);
export const TACIT: { [K in keyof typeof TACIT_MAINNET]: Address | Hex } = IS_SEPOLIA ? sepoliaOrThrow() : TACIT_MAINNET;

function sepoliaOrThrow() {
  if (!TACIT_SEPOLIA) throw new Error("Sepolia build without the Sepolia address module (next.config.ts alias)");
  return TACIT_SEPOLIA;
}

export const SHORT_WINDOW_LABEL = "TESTNET ONLY: 30-minute window, not mainnet code";
