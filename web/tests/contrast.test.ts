import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");
// r8: dark is the default (:root); light is the [data-theme="light"] override.
const block = (dark: boolean) => (dark ? css.slice(0, css.indexOf('[data-theme="light"]')) : css.slice(css.indexOf('[data-theme="light"]')));
const v = (b: string, name: string) => b.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))![1]!;
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe("colour contrast (WCAG AA, 4.5:1)", () => {
  for (const dark of [false, true]) {
    const b = block(dark);
    for (const fg of ["ink", "mute", "accent", "danger", "warn"]) for (const bg of ["paper", "raise"]) {
      it(`${dark ? "dark" : "light"}: ${fg} on ${bg}`, () => expect(ratio(v(b, fg), v(b, bg))).toBeGreaterThanOrEqual(4.5));
    }
    it(`${dark ? "dark" : "light"}: text on the ink button and banner`, () => expect(ratio(v(b, "on-ink"), v(b, "ink"))).toBeGreaterThanOrEqual(4.5));
    it(`${dark ? "dark" : "light"}: text on the ember button`, () => expect(ratio(v(b, "on-accent"), v(b, "accent"))).toBeGreaterThanOrEqual(4.5));
  }
  it("keeps radius at or below 4px and uses no gradients or shadows", () => {
    const all = css + readFileSync(join(__dirname, "../src/app/site.css"), "utf8");
    expect(all).not.toMatch(/gradient\(|box-shadow|text-shadow|filter:\s*blur/);
    for (const m of all.matchAll(/border-radius:\s*(\d+)px/g)) expect(Number(m[1])).toBeLessThanOrEqual(4);
  });
  it("uses at most five font sizes", () => {
    const all = css + readFileSync(join(__dirname, "../src/app/site.css"), "utf8");
    const sizes = new Set([...all.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1]!.trim()).filter((x) => !/^(inherit|0\.9em)$/.test(x)));
    // Every size is one of the five tokens.
    for (const s of sizes) expect(s).toMatch(/^var\(--t-[1-5]\)$/);
    const defs = css.match(/--t-1:[^;]+;\s*--t-2:[^;]+;\s*--t-3:[^;]+;\s*--t-4:[^;]+;\s*--t-5:[^;]+;/);
    expect(defs).not.toBeNull();
  });
});
