import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const OUT = resolve(__dirname, "../..", process.env.SHOT_DIR ?? "docs/r7/screenshots");
mkdirSync(OUT, { recursive: true });
const BANNER = "Preview: minting isn't open yet. Contracts aren't deployed.";
const EXAMPLE = "Example: preview data, not a real token";
const live = process.env.PREVIEW_BASE_URL !== undefined;

/** A fake browser wallet that records every request. In preview, nothing may ever reach it. */
test.beforeEach(async ({ page }, info) => {
  // r8: dark is the default; the light projects choose light the way a visitor does (the footer toggle stores it).
  if (info.project.name.endsWith("light")) await page.addInitScript(() => localStorage.setItem("tf-theme", "light"));
  await page.addInitScript(() => {
    const w = window as unknown as { __walletCalls: string[]; ethereum: unknown };
    w.__walletCalls = [];
    w.ethereum = { request: async (a: { method: string }) => { w.__walletCalls.push(a.method); return []; }, on() {}, removeListener() {} };
  });
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function exampleHref(page: Page, symbol: string) {
  await page.goto("/");
  const link = page.locator(`a[href^="/launch/"]`, { hasText: new RegExp(`^${symbol}$`) }).first();
  await expect(link).toBeAttached();
  return (await link.getAttribute("href"))!;
}

/** Every page: the banner, the footer, no sideways scroll, axe WCAG 2.1 AA, no console errors, no wallet calls; a screenshot. */
async function check(page: Page, name: string, project: string, errors: string[]) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(BANNER)).toBeVisible();
  await expect(page.getByText("Built on Tacit. Community project, not an official Tacit product.")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "no horizontal scroll").toBeLessThanOrEqual(0);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __walletCalls: string[] }).__walletCalls)).toEqual([]);
  expect(errors, "console errors").toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (!live) await page.screenshot({ path: join(OUT, `${name}-${project}.png`), fullPage: true });
}

/** The disabled action: focusable, aria-disabled, and explains itself with "Opens at launch". */
async function expectSoon(page: Page, name: RegExp) {
  const b = page.getByRole("button", { name });
  await expect(b).toBeVisible();
  await expect(b).toBeDisabled();
  await expect(b).toHaveAccessibleDescription("Opens at launch");
  await b.focus();
  await expect(page.getByRole("tooltip", { name: "Opens at launch" }).filter({ visible: true }).first()).toBeVisible();
  await b.click({ force: true }); // does nothing
}

test("board", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Launches" })).toBeVisible();
  for (const s of ["EXMOTH", "EXKTTL", "EXLNTN"]) await expect(page.getByRole("link", { name: s, exact: true }).first()).toBeAttached();
  // The refunding example never graduates: its rug check says refunds are open, not that liquidity will lock.
  const lntn = page.locator("tr", { hasText: "EXLNTN" });
  if (info.project.name.startsWith("1440")) await expect(lntn.locator(".check")).toHaveText("4/4 pass · refunds open");
  await expect(page.getByText(EXAMPLE).filter({ visible: true }).first()).toBeVisible();
  await expectSoon(page, /^Connect wallet$/);
  await check(page, "01-board", info.project.name, errors);
});

test("launch page, minting (example)", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto(await exampleHref(page, "EXMOTH"));
  await expect(page.getByText(EXAMPLE).first()).toBeVisible();
  await expect(page.getByRole("progressbar", { name: /EXMOTH mint progress/ })).toHaveAttribute("aria-valuenow", "712");
  await expect(page.getByText("338", { exact: true })).toBeVisible(); // mints left
  await expect(page.getByText(/Mint 10,000 EXMOTH for 0.25 TAC/)).toBeVisible();
  await expect(page.getByText("Time left", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rug check" })).toBeVisible();
  await expectSoon(page, /^Mint 10,000 EXMOTH$/);
  // The trade panel is a compact, disabled note until the sell-out.
  await expect(page.getByText("Trading opens automatically when this launch sells out.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trading opens at sell-out" })).toBeDisabled();
  await check(page, "02-launch-minting", info.project.name, errors);
});

test("token page, graduated (example), with the trade panel", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto(await exampleHref(page, "EXKTTL"));
  await expect(page.getByText(EXAMPLE).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pool" })).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("LP locked, from example values");
  await expect(page.getByRole("img", { name: /EXKTTL price for 10,000 tokens/ })).toBeVisible();
  await expect(page.getByText("TacForge takes 0% on trades; only Tacit's AMM pool fee applies.")).toBeVisible();
  await expect(page.locator("#trade-quote").getByText("0.30%")).toBeVisible(); // the pool's fee
  // Buy: a quick amount gives a quote with price impact and a minimum after the default 2% slippage.
  await page.getByRole("button", { name: "5 TAC", exact: true }).click();
  await expect(page.getByLabel("You pay (TAC)")).toHaveValue("5");
  await expect(page.locator("#trade-quote")).toContainText("Minimum received, after 2% slippage");
  await expect(page.locator("#trade-quote dd").nth(0)).toContainText("EXKTTL");
  // Amber above 5% impact, red above 15% with a confirmation box.
  await page.getByLabel("You pay (TAC)").fill("20");
  await expect(page.getByText(/High price impact/)).toBeVisible();
  await page.getByLabel("You pay (TAC)").fill("80");
  await expect(page.getByText(/Very high price impact/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /I understand and accept this price impact/ })).toBeVisible();
  // Slippage presets and the custom cap.
  await page.getByRole("button", { name: "5%", exact: true }).click();
  await expect(page.locator("#trade-quote")).toContainText("after 5% slippage");
  await page.getByLabel(/Custom slippage/).fill("25");
  await expect(page.getByText("Enter a slippage above 0 and at most 20%.")).toBeVisible();
  await page.getByLabel(/Custom slippage/).fill("");
  // Sell: 100% is exactly the (example) balance.
  await page.getByRole("button", { name: "Sell", exact: true }).click();
  await page.getByRole("button", { name: "100%", exact: true }).click();
  await expect(page.getByLabel("You sell (EXKTTL)")).toHaveValue("250000");
  await expectSoon(page, /^Swap EXKTTL for TAC$/);
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByRole("button", { name: "1 TAC", exact: true }).click();
  await check(page, "03-token-graduated", info.project.name, errors);
});

test("launch page, refunding (example)", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto(await exampleHref(page, "EXLNTN"));
  await expect(page.locator(".rug-summary")).toHaveText("4/4 pass · refunds open");
  await expect(page.getByText(EXAMPLE).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Refunds are open" })).toBeVisible();
  await expectSoon(page, /^Refund your tokens$/);
  await expect(page.getByRole("heading", { name: "Trade" })).toHaveCount(0); // hidden during refunds
  await check(page, "04-launch-refunding", info.project.name, errors);
});

test("create flow", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/create");
  await expect(page.getByRole("heading", { level: 1, name: "Create a launch" })).toBeVisible();
  await expectSoon(page, /^Create launch for 20 TAC$/);
  await page.getByLabel(/^Name/).fill("Tacit Token");
  await expect(page.getByRole("button", { name: "Reserved name or ticker" })).toBeDisabled();
  await page.getByLabel(/^Name/).fill("");
  await check(page, "05-create", info.project.name, errors);
});

test("treasury reads the real Safe on mainnet", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/treasury");
  await expect(page.getByText("0% to creators. 0% to the team.")).toBeVisible();
  await expect(page.getByRole("link", { name: "0xA18526e8816f201d29934cBAaAF6731EfFD0668E" }).first()).toHaveAttribute("href", "https://etherscan.io/address/0xA18526e8816f201d29934cBAaAF6731EfFD0668E");
  await expect(page.getByText(/Safe multisig, 2 of 3 signers/).first()).toBeVisible();
  await expect(page.getByText(/Read from Ethereum mainnet at block/)).toBeVisible();
  await check(page, "06-treasury", info.project.name, errors);
});

test("how it works, with tokenomics", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "Tokenomics" })).toBeVisible();
  await expect(page.getByText("Minted: 10,500,000 (50%)")).toBeVisible();
  await expect(page.getByText("Reserved for the pool: 10,500,000 (50%)")).toBeVisible();
  await page.getByLabel("Number of mints (1 to 1,050)").fill("100");
  const out = page.locator("dl[aria-live]");
  await expect(out).toContainText("25.25 TAC");
  await expect(out).toContainText("1,000,000 tokens");
  await expect(out).toContainText("4.7619%");
  await expect(out).toContainText("9.5238%");
  await expect(page.getByText(/G16/)).toBeVisible();
  await check(page, "07-how-it-works", info.project.name, errors);
});

test("risks", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/risks");
  await expect(page.getByRole("heading", { level: 1, name: "Risks" })).toBeVisible();
  await expect(page.getByText(/TacForge is AI-reviewed, not human-audited/)).toBeVisible();
  await expect(page.getByText(/Graduation can fail/)).toBeVisible();
  await check(page, "08-risks", info.project.name, errors);
});

test("faq", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/faq");
  for (const q of ["Why is only 50% of the supply minted?", "What happens when a launch sells out?", "What if it doesn't sell out?", "What if graduation fails?", "Where do the fees go?", "Does the creator or the team get anything?", "Has it been audited?"]) {
    await expect(page.getByRole("heading", { level: 2, name: q })).toBeVisible();
  }
  await expect(page.getByText(/0% to creators and 0% to the team/)).toBeVisible();
  await check(page, "09-faq", info.project.name, errors);
});
