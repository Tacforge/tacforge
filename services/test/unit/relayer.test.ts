import { describe, expect, it } from "vitest";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import type { Address } from "viem";
import { loadConfig } from "../../src/shared/config.js";
import { mintAuthTypes, mintDomain } from "../../src/shared/eip712.js";
import { Relayer, RelayError } from "../../src/relayer/relayer.js";
import { relayerApp } from "../../src/relayer/server.js";

const FACTORY = "0x000000000000000000000000000000000000fac7" as Address;
const LAUNCH = "0x00000000000000000000000000000000000000B1" as Address;
const cfg = (o: Record<string, string> = {}) =>
  loadConfig({ RPC_URL: "http://127.0.0.1:8545", CHAIN_ID: "31337", FACTORY_ADDRESS: FACTORY, EXPERIMENTAL_GASLESS: "1", MAX_GAS_PRICE_GWEI: "5", ...o } as any);

/** A fake chain: 1 gwei gas, 1,000 TAC per ETH, 100k gas per call. */
function fakes(o: { gasPrice?: bigint; isLaunch?: boolean; nonceUsed?: boolean; minted?: bigint } = {}) {
  const sent: any[] = [];
  const client: any = {
    estimateFeesPerGas: async () => ({ maxFeePerGas: o.gasPrice ?? 10n ** 9n }),
    getGasPrice: async () => o.gasPrice ?? 10n ** 9n,
    readContract: async ({ functionName }: any) =>
      functionName === "isLaunch" ? (o.isLaunch ?? true)
      : functionName === "nonceUsed" ? (o.nonceUsed ?? false)
      : functionName === "minted" ? (o.minted ?? 100n)
      : functionName === "MINTS" ? 1050n
      : functionName === "GRADUATION_BOUNTY" ? 2625n * 10n ** 15n
      : 1000n * 10n ** 18n,
    estimateContractGas: async () => 100_000n,
    simulateContract: async () => ({ result: undefined }),
  };
  const wallet = { account: { address: "0x00000000000000000000000000000000000000EE" as Address }, writeContract: async (a: any) => (sent.push(a), `0x${"11".repeat(32)}` as `0x${string}`) };
  return { client, wallet, sent };
}

async function signedMint(maxRelayerFee: bigint, deadline = 10n ** 10n) {
  const acct = privateKeyToAccount(generatePrivateKey()); // throwaway key, created and dropped inside the test
  const auth = { payer: acct.address, to: acct.address, maxRelayerFee, nonce: 7n, deadline };
  const signature = await acct.signTypedData({ domain: mintDomain(31337, LAUNCH), types: mintAuthTypes, primaryType: "MintAuth", message: auth });
  return { launch: LAUNCH, auth, signature };
}

describe("Relayer", () => {
  it("relays a valid mint, charging the priced fee rather than the signed maximum", async () => {
    const f = fakes();
    const r = new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet });
    const out = await r.mint(await signedMint(10n ** 18n));
    // (100k + 40k fee-transfer) gas × 1 gwei = 0.00014 ETH = 0.14 TAC, +10% = 0.154 TAC
    expect(out.relayerFee).toBe(154n * 10n ** 15n);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].functionName).toBe("mintBySig");
    expect(f.sent[0].args[2]).toBe(154n * 10n ** 15n);
  });
  it("charges less on the graduating mint, because the relayer receives the 2.625 TAC bounty", async () => {
    const f = fakes({ minted: 1049n });
    f.client.estimateContractGas = async () => 2_960_000n; // (2.96M + 40k) gas × 1 gwei = 0.003 ETH = 3 TAC, +10% = 3.3 TAC
    const r = new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet });
    const out = await r.mint(await signedMint(10n ** 18n));
    expect(out.relayerFee).toBe(675n * 10n ** 15n); // 3.3 TAC cost − 2.625 TAC bounty
  });
  it("refuses when the experimental switch is off", async () => {
    const f = fakes();
    const r = new Relayer({ cfg: cfg({ EXPERIMENTAL_GASLESS: "0" }), client: f.client, wallet: f.wallet });
    await expect(r.mint(await signedMint(10n ** 18n))).rejects.toMatchObject({ status: 503, code: "experimental_disabled" });
  });
  const cases: [string, any, () => Promise<any>, number, string][] = [
    ["fee too low", {}, () => signedMint(10n ** 16n), 402, "fee_too_low"],
    ["gas above cap", { gasPrice: 6n * 10n ** 9n }, () => signedMint(10n ** 18n), 503, "gas_too_high"],
    ["unknown launch", { isLaunch: false }, () => signedMint(10n ** 18n), 400, "unknown_launch"],
    ["nonce used", { nonceUsed: true }, () => signedMint(10n ** 18n), 409, "nonce_used"],
    ["deadline too soon", {}, () => signedMint(10n ** 18n, 1n), 422, "deadline_too_soon"],
  ];
  for (const [name, o, make, status, code] of cases) {
    it(`refuses: ${name}`, async () => {
      const f = fakes(o);
      const r = new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet });
      await expect(r.mint(await make())).rejects.toMatchObject({ status, code });
      expect(f.sent).toHaveLength(0);
    });
  }
  it("refuses a signature from someone other than the payer", async () => {
    const f = fakes();
    const r = new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet });
    const req = await signedMint(10n ** 18n);
    req.auth.payer = "0x00000000000000000000000000000000000000C0" as Address;
    await expect(r.mint(req)).rejects.toMatchObject({ status: 400, code: "bad_signature" });
  });
  it("won't relay the same authorisation twice at once", async () => {
    const f = fakes();
    let release!: () => void;
    f.client.simulateContract = () => new Promise((res) => (release = () => res({})));
    const r = new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet });
    const req = await signedMint(10n ** 18n);
    const first = r.mint(req);
    await new Promise((res) => setTimeout(res, 10));
    await expect(r.mint(req)).rejects.toMatchObject({ status: 409, code: "in_flight" });
    release();
    await first;
  });
});

describe("relayer HTTP", () => {
  it("validates input, rate-limits and maps errors", async () => {
    const f = fakes();
    const app = relayerApp(new Relayer({ cfg: cfg(), client: f.client, wallet: f.wallet }), { experimental: true });
    const health = await app.request("/health");
    expect(await health.json()).toMatchObject({ ok: true, experimental: true, enabled: true });
    expect((await app.request("/v1/mint", { method: "POST", body: "{bad" })).status).toBe(400);
    const bad = await app.request("/v1/mint", { method: "POST", body: JSON.stringify({ launch: "nope" }) });
    expect(bad.status).toBe(400);
    const m = await signedMint(10n ** 16n);
    const body = JSON.stringify({ launch: m.launch, signature: m.signature, auth: { ...m.auth, maxRelayerFee: m.auth.maxRelayerFee.toString(), nonce: "7", deadline: m.auth.deadline.toString() } });
    const low = await app.request("/v1/mint", { method: "POST", body });
    expect(low.status).toBe(402);
    expect(await low.json()).toMatchObject({ error: "fee_too_low", requiredFee: "154000000000000000" });
    const quote = await app.request("/v1/quote?action=mintGraduating");
    expect(await quote.json()).toMatchObject({ action: "mintGraduating", gas: "900000" }) // above GRADUATION_MIN_GAS (700k) plus the mint itself;
    expect((await app.request("/v1/mint", { method: "POST", body: "x".repeat(20_000) })).status).toBe(413);
  });
});
