import { z } from "zod";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";

/** Tacit mainnet contracts (docs/AUDIT-BRIEF.md §4). Public constants, not configuration. */
export const TACIT = {
  pool: "0x000000000Ed1eabD231Be41d93b719056F7febFC",
  publicAmm: "0x00000000E36C7EC997CC59DCda9E03673B448119",
  router: "0x000000005dA3E3B73726af3c774Deeb9472D4992",
  tac: "0xA1313eb9f3A445606D9583bcAc3ebeB56a858279",
  tacAssetId: "0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b",
  ethAssetId: "0x3cba71e1114af183cdeacc6b8457a474d17529fd28704480ca799d0d03126f34",
} as const satisfies Record<string, Address | Hex>;

const address = z.string().refine((s) => isAddress(s), "not an address").transform((s) => getAddress(s));
const flag = z.enum(["0", "1"]).default("0").transform((v) => v === "1");

const schema = z.object({
  RPC_URL: z.url(),
  /** Optional private submission endpoint (e.g. a Flashbots Protect RPC), so signed payloads can't be front-run. */
  SUBMIT_RPC_URL: z.url().optional(),
  CHAIN_ID: z.coerce.number().int().positive(),
  FACTORY_ADDRESS: address,
  ACTIVATOR_ADDRESS: address.optional(),
  TREASURY_ADDRESS: address.optional(),
  EXPERIMENTAL_GASLESS: flag,
  EXPERIMENTAL_PRIVATE: flag,
  MAX_GAS_PRICE_GWEI: z.coerce.number().positive().default(5),
  /** Margin over gas cost, in basis points. Any surplus is swept weekly to the Treasury (`pnpm sweep`). */
  FEE_MARGIN_BPS: z.coerce.number().int().min(0).max(100_000).default(1000),
  /** ETH the bot wallet keeps for gas; everything above it, in TAC, goes to the Treasury. */
  GAS_BUFFER_ETH: z.coerce.number().positive().default(0.05),
  /** Smallest TAC surplus worth a transfer. */
  SWEEP_MIN_TAC: z.coerce.number().nonnegative().default(1),
  /** The monitor warns if the bot holds more ETH than this (it should hold only the buffer). */
  MAX_BOT_ETH: z.coerce.number().positive().default(0.1),
  PORT: z.coerce.number().int().positive().default(8787),
  BOT_PRIVATE_KEY: z
    .string()
    .optional()
    .refine((k) => k === undefined || k === "" || (isHex(k) && k.length === 66), "BOT_PRIVATE_KEY must be 0x + 64 hex"),
  ALERT_WEBHOOK_URL: z.union([z.url(), z.literal("")]).optional(),
  MIN_BOT_ETH: z.coerce.number().nonnegative().default(0.02),
  POLL_SECONDS: z.coerce.number().int().positive().default(30),
  STATE_FILE: z.string().optional(),
});

export type Config = Omit<z.infer<typeof schema>, "BOT_PRIVATE_KEY"> & {
  /** Held in a closure so it can't end up in a log line or JSON dump of the config. */
  botKey: () => Hex | undefined;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Report which variables are wrong, never their values.
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    throw new Error(`invalid configuration: ${fields.join(", ")}`);
  }
  // The gasless and private paths stay off on mainnet in this release: Tacit hasn't confirmed how its relay treats
  // our recipes (Q4) or relay fees for new tokens (Q8). Turning them on needs a code change, not just a setting.
  if (parsed.data.CHAIN_ID === 1 && (parsed.data.EXPERIMENTAL_GASLESS || parsed.data.EXPERIMENTAL_PRIVATE)) {
    throw new Error("EXPERIMENTAL_GASLESS and EXPERIMENTAL_PRIVATE are disabled on mainnet in this release (docs/QUESTIONS-FOR-TACIT.md Q4, Q8)");
  }
  const { BOT_PRIVATE_KEY, ...rest } = parsed.data;
  const key = BOT_PRIVATE_KEY ? (BOT_PRIVATE_KEY as Hex) : undefined;
  return Object.freeze({ ...rest, botKey: () => key });
}
