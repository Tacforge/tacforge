import { describe, expect, it } from "vitest";
import { checkName, checkSymbol, isReservedName, isReservedSymbol, skeleton } from "@/lib/lookalike";

describe("reserved names (mirror of the factory contract)", () => {
  it("matches the contract's rule: A–Z lowercased, exact 'tacit token', contains 'tacforge' or 'official', ticker 'tac'", () => {
    for (const n of ["Tacit Token", "TACIT TOKEN", "tacforge", "My TACFORGE", "xTacForgex", "Official", "unofficial fan coin"]) expect(isReservedName(n), n).toBe(true);
    for (const n of ["Tacit Tokens", " Tacit Token", "Tac Forge", "Offical", "Tасforge" /* Cyrillic а, с */, "Tacit"]) expect(isReservedName(n), n).toBe(false);
    for (const t of ["TAC", "tac", "Tac"]) expect(isReservedSymbol(t), t).toBe(true);
    for (const t of ["TACO", "TAC ", "ТАС" /* Cyrillic */, "T4C"]) expect(isReservedSymbol(t), t).toBe(false);
  });

  it("reports reserved names as blocked and never as a tick-box warning", () => {
    const r = checkName("TacForge Moon");
    expect(r.blocked).toHaveLength(1);
    expect(r.warnings.filter((w) => w.includes("TacForge"))).toEqual([]);
  });

  it("leaves what the contract can't catch to the tick-box warning", () => {
    for (const n of ["Tac Forge", "Tасforge", "Tac1t", "0fficial"]) {
      const r = checkName(n);
      expect(r.blocked, n).toEqual([]);
      expect(r.warnings.length, n).toBeGreaterThan(0);
    }
  });
});

describe("lookalike names", () => {
  it("blocks the names the factory reserves, in any case", () => {
    expect(checkName("Tacit Token").blocked).toHaveLength(1);
    expect(checkName("tAcIt tOkEn").blocked).toHaveLength(1);
    expect(checkName("My TacForge Coin").blocked).toHaveLength(1);
    expect(checkName("The OFFICIAL one").blocked).toHaveLength(1);
    expect(checkSymbol("tac").blocked).toHaveLength(1);
    expect(checkSymbol("TAC").blocked).toHaveLength(1);
  });

  it("warns on digit-for-letter spellings of Tacit", () => {
    for (const n of ["Tac1t", "T4cit", "TAC!T", "Taclt", "7acit Inu", "t a c i t"]) expect(checkName(n).warnings.length, n).toBeGreaterThan(0);
  });

  it("warns on Cyrillic and Greek homoglyphs", () => {
    const cyr = checkName("Тасit"); // Cyrillic Т, а, с
    expect(cyr.warnings.some((w) => w.includes("Cyrillic"))).toBe(true);
    expect(cyr.warnings.some((w) => w.includes('"Tacit"'))).toBe(true);
    expect(checkName("Τacit").warnings.some((w) => w.includes("Greek"))).toBe(true);
    expect(checkSymbol("ТАС").warnings.some((w) => w.includes('"TAC"'))).toBe(true);
  });

  it("warns on invisible characters and extra spaces", () => {
    expect(checkName("Moth​").warnings).toContain("Contains invisible characters.");
    expect(checkName(" Moth").warnings).toContain("Has extra spaces.");
  });

  it("leaves ordinary names alone", () => {
    for (const n of ["Lantern Moth", "Night Heron", "Copper Kettle"]) expect(checkName(n)).toEqual({ blocked: [], warnings: [] });
    for (const s of ["MOTH", "HERON", "TACO"]) expect(checkSymbol(s).warnings.filter((w) => w.includes("TAC"))).toEqual(s === "TACO" ? [] : []);
  });

  it("maps confusables to a skeleton", () => {
    expect(skeleton("Тас1т")).toBe("tacit");
    expect(skeleton("T4CF0RG3")).toBe("tacforge");
    expect(skeleton("$ALT")).toBe("sait"); // l reads as i on purpose, which is how "Taclt" is caught
  });
});
