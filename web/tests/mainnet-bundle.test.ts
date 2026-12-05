/**
 * A mainnet build must contain only mainnet addresses. Builds the site exactly as production is built today (mainnet
 * Tacit addresses, preview mode) into its own folder, then scans every output file (browser chunks, server code,
 * source maps) for every Sepolia address TacForge has used. Takes about a minute.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TACIT_SEPOLIA, SEPOLIA_SHORT_WINDOW_FACTORY } from "../src/lib/tacit-sepolia";
import { TACIT_MAINNET } from "../src/lib/tacit";

const ROOT = join(__dirname, "..");
const OUT = ".next-bundle-check";

// Tacit on Sepolia, tTAC, and TacForge's own Sepolia deployments (r9 and r10; docs/SEPOLIA.md, docs/SEPOLIA-RESULTS.md).
const SEPOLIA_ADDRESSES = [
  ...Object.entries(TACIT_SEPOLIA!).filter(([k]) => k !== "ethAssetId").map(([, v]) => v), // ethAssetId is the same id on both networks
  SEPOLIA_SHORT_WINDOW_FACTORY!,
  "0x7Fe502B49dE82C70f45c6A43D1b23FB7D351d955", // r10 factory
  "0x1d2b65Fd714B1492Af81edDCEDd36AcB05680e6B", // r10 mint implementation
  "0xAFFa4310E4AF777B07290B03264dBADBe4DCFD7a", // r10 token implementation
  "0xdB7d549064237480Bac664854E4BB415CF189a13", // r9 factory
  "0x267fbb3D0e1e68763aA5D1184D7dAFCB0bB40947", // r9 short-window factory
  "0x92AdA49A208487B7EC0087E0A91931C5462A7072", // Sepolia Treasury
  "0x7F35B5773e06ad983fd460436540Ecb0eccf1e36", // Sepolia activator
  "0x34200221A631B48663A421b951494b8da10AF8f1", // Sepolia Safe
].map((a) => a.toLowerCase().slice(2));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === "cache" ? [] : files(p)) : [p];
  });
}

describe("mainnet bundle", () => {
  it("contains no Sepolia address, and does contain mainnet TAC", () => {
    const env: NodeJS.ProcessEnv = { ...process.env, PREVIEW: "1", NEXT_DIST_DIR: OUT, NODE_ENV: "production" };
    delete env.NEXT_PUBLIC_TACFORGE_CHAIN_ID;
    rmSync(join(ROOT, OUT), { recursive: true, force: true });
    execFileSync("pnpm", ["exec", "next", "build"], { cwd: ROOT, env, stdio: "pipe" });
    const all = files(join(ROOT, OUT));
    const hits: string[] = [];
    let mainnetTac = 0;
    for (const f of all) {
      const text = readFileSync(f, "latin1").toLowerCase();
      for (const a of SEPOLIA_ADDRESSES) if (text.includes(a)) hits.push(`${f.slice(ROOT.length + 1)}: 0x${a}`);
      if (text.includes(TACIT_MAINNET.tac.toLowerCase().slice(2))) mainnetTac++;
    }
    expect(all.length).toBeGreaterThan(50);
    expect(hits).toEqual([]);
    expect(mainnetTac).toBeGreaterThan(0);
    rmSync(join(ROOT, OUT), { recursive: true, force: true });
  }, 600_000);
});
