import type { Address, Hex } from "viem";

/**
 * Sepolia only (public testnet demo): Tacit's unmodified contracts deployed from source, with tTAC, a no-value stand-in
 * for TAC (docs/SEPOLIA.md). A mainnet build never includes this file: next.config.ts swaps the
 * "tacforge-sepolia-addresses" import for tacit-sepolia.stub.ts unless NEXT_PUBLIC_TACFORGE_CHAIN_ID=11155111, and
 * tests/mainnet-bundle.test.ts checks that a built mainnet bundle contains none of these addresses.
 */
export const TACIT_SEPOLIA: Record<"pool" | "publicAmm" | "router" | "tac" | "tacAssetId" | "ethAssetId", Address | Hex> | null = {
  pool: "0xF7FE2Cfa2bf72DdFE1dDb034297206A1B63951A5",
  publicAmm: "0x95d389dDb80c2d3253D947991a628D3Cc737Df84",
  router: "0xD4DEb00AC1f9D4bAB156D14a38D8d951044e4898",
  tac: "0x18717d3E72e07e7BF7d28F2224b416C6A10ce800", // tTAC: testnet only, no value
  tacAssetId: "0x2580eb68d10fbe12ef4a6b0546dee5bee25f89e888f9433c4ed4dd06ff2a079a",
  ethAssetId: "0x3cba71e1114af183cdeacc6b8457a474d17529fd28704480ca799d0d03126f34",
};

/** TESTNET ONLY: the generated 30-minute-window factory used to demonstrate refunds (docs/SEPOLIA.md §3). */
export const SEPOLIA_SHORT_WINDOW_FACTORY: Address | null = "0x42980380e1FaCc8348E138Aa103e81B5C8079fF8";
