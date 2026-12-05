import { afterEach, describe, expect, it, vi } from "vitest";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const load = async (chain?: string) => {
  vi.resetModules();
  vi.unstubAllEnvs();
  if (chain) vi.stubEnv("NEXT_PUBLIC_TACFORGE_CHAIN_ID", chain);
  return { ...(await import("@/lib/config")), ...(await import("@/lib/tacit")), ...(await import("@/lib/tx")) };
};
afterEach(() => vi.unstubAllEnvs());

describe("Sepolia testnet mode", () => {
  it("needs both the network name and chain 11155111, and lists the testnet-only factory", async () => {
    const m = await load("11155111");
    const c = m.siteConfig(env({ TACFORGE_NETWORK: "sepolia", TACFORGE_CHAIN_ID: "11155111" }));
    expect(c.network).toBe("sepolia");
    expect(c.explorer).toBe("https://sepolia.etherscan.io");
    expect(c.extraFactories).toEqual([m.SEPOLIA_SHORT_WINDOW_FACTORY]);
    expect(m.TAC).toBe(m.TACIT_SEPOLIA!.tac);
  });
  it("keeps gasless and private off on Sepolia", async () => {
    const m = await load("11155111");
    const c = m.siteConfig(env({ TACFORGE_NETWORK: "sepolia", TACFORGE_CHAIN_ID: "11155111", TACFORGE_EXPERIMENTAL_PRIVATE: "1", TACFORGE_EXPERIMENTAL_GASLESS: "1" }));
    expect(c.experimentalPrivate || c.experimentalGasless).toBe(false);
  });
  it("uses mainnet Tacit addresses by default and never lists the testnet factory there", async () => {
    const m = await load();
    expect(m.TAC).toBe(m.TACIT_MAINNET.tac);
    expect(m.siteConfig(env({ TACFORGE_NETWORK: "mainnet", TACFORGE_CHAIN_ID: "1" })).extraFactories).toEqual([]);
  });
  it("refuses a mainnet config built with Sepolia addresses, and the reverse", async () => {
    const s = await load("11155111");
    expect(() => s.siteConfig(env({ TACFORGE_NETWORK: "mainnet", TACFORGE_CHAIN_ID: "1" }))).toThrow(/Sepolia Tacit addresses/);
    const m = await load();
    expect(() => m.siteConfig(env({ TACFORGE_NETWORK: "sepolia", TACFORGE_CHAIN_ID: "11155111" }))).toThrow(/NEXT_PUBLIC_TACFORGE_CHAIN_ID/);
  });
});
