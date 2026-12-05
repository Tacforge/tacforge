import { z } from "zod";
import { getAddress, isAddress, isHex, type Hex } from "viem";

const address = z.string().refine((s) => isAddress(s), "not an address").transform((s) => getAddress(s));
const uint = z.string().regex(/^\d{1,78}$/, "decimal integer string").transform((s) => BigInt(s));
const bytes32 = z.string().refine((s) => isHex(s) && s.length === 66, "bytes32").transform((s) => s as Hex);
const signature = z.string().refine((s) => isHex(s) && (s.length === 132 || s.length === 130), "65- or 64-byte signature").transform((s) => s as Hex);

export const permit = z.object({
  value: uint,
  deadline: uint,
  v: z.number().int().min(0).max(255),
  r: bytes32,
  s: bytes32,
});
export const NO_PERMIT = { value: 0n, deadline: 0n, v: 0, r: `0x${"0".repeat(64)}` as Hex, s: `0x${"0".repeat(64)}` as Hex };

export const mintRequest = z.object({
  launch: address,
  auth: z.object({ payer: address, to: address, maxRelayerFee: uint, nonce: uint, deadline: uint }),
  signature,
  permit: permit.optional(),
});

export const refundRequest = z.object({
  launch: address,
  auth: z.object({ holder: address, amount: uint, maxRelayerFee: uint, nonce: uint, deadline: uint }),
  signature,
  permit: permit.optional(),
});

export const launchRequest = z.object({
  params: z.object({
    name: z.string().min(1).max(64),
    symbol: z.string().min(1).max(32),
    metadataURI: z.string().max(512),
  }),
  auth: z.object({ creator: address, maxRelayerFee: uint, nonce: uint, deadline: uint }),
  signature,
  permit: permit.optional(),
});

export type MintRequest = z.infer<typeof mintRequest>;
export type RefundRequest = z.infer<typeof refundRequest>;
export type LaunchRequest = z.infer<typeof launchRequest>;
