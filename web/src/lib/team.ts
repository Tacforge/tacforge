import { getAddress, type Address } from "viem";

/**
 * Site config: addresses run by the TacForge team, fixed in code per chain id (not environment variables), so a
 * hosting setting can't hide or fake them. Changes go through a reviewed commit.
 *
 * - `testLaunches`: the team's mainnet test launches, "Refund Test" (RFTEST) and "Graduation Test" (GRTEST), from
 *   docs/LAUNCH-CHECKLIST.md §4. The site labels them "Test launch, run by the TacForge team" and the board hides them
 *   unless the visitor asks to see them. Mainnet entries are added right after each test launch is created.
 * - `botWallets`: the relayer and activator wallet. Its TAC transfers to the Treasury are the weekly surplus sweep,
 *   listed in the Treasury ledger as "Relayer surplus" (docs/TREASURY.md).
 *
 * Chain 31337 is the local dev chain (`pnpm dev:chain`), whose addresses are deterministic; `tests/fork.test.ts`
 * checks they still match what the script creates.
 */
export type Team = { testLaunches: readonly Address[]; botWallets: readonly Address[] };

const TEAM: Record<number, Team> = {
  1: { testLaunches: [], botWallets: [] },
  31337: {
    testLaunches: ["0x2536c10bEFae6fd47800F9745208f209F1eB2B9E"],
    botWallets: ["0x41b97e098Fc247F8aB9999E89d89340abE2C93cf"],
  },
};

export const TEST_LAUNCH_LABEL = "Test launch, run by the TacForge team";

export function teamFor(chainId: number): Team {
  const t = TEAM[chainId] ?? { testLaunches: [], botWallets: [] };
  return { testLaunches: t.testLaunches.map((a) => getAddress(a)), botWallets: t.botWallets.map((a) => getAddress(a)) };
}

const has = (list: readonly Address[], a: string) => list.some((x) => x.toLowerCase() === a.toLowerCase());
export const isTestLaunch = (chainId: number, mint: string) => has(teamFor(chainId).testLaunches, mint);
export const isBotWallet = (chainId: number, a: string) => has(teamFor(chainId).botWallets, a);
