import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = join(__dirname, "../../docs/phase4/screenshots");
mkdirSync(OUT, { recursive: true });

async function launchHref(page: Page, symbol: string) {
  await page.goto("/");
  const link = page.locator(`a[href^="/launch/"]`, { hasText: new RegExp(`^${symbol}$`) }).first();
  await expect(link).toBeAttached();
  return (await link.getAttribute("href"))!;
}

/** Shared checks on every page: banner, footer, no sideways scroll, axe (WCAG 2.1 AA), then a full-page screenshot. */
async function check(page: Page, name: string, width: string) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("LOCAL TEST DATA")).toBeVisible();
  await expect(page.getByText("Built on Tacit. Community project, not an official Tacit product.")).toBeVisible();
  await expect(page.locator("footer").getByText(/Safe multisig, 2 of 3 signers \(read live\)/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "no horizontal scroll").toBeLessThanOrEqual(0);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  await page.screenshot({ path: join(OUT, `${name}-${width}.png`), fullPage: true });
}

test("launch board (home)", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2, name: "Launches" })).toBeVisible();
  for (const s of ["KTTL", "HERON", "MOTH", "SALT", "LNTN"]) await expect(page.getByRole("link", { name: s, exact: true }).first()).toBeAttached();
  await expect(page.getByText("4/4 pass · liquidity locks at graduation").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/4\/5 pass/)).toHaveCount(0);
  await expect(page.getByText("5/5 pass").filter({ visible: true }).first()).toBeVisible();
  // The team's test launch is hidden until asked for, then labelled.
  await expect(page.getByRole("link", { name: "RFTEST", exact: true })).toHaveCount(0);
  if (info.project.name === "1440") {
    await page.getByRole("checkbox", { name: "Show the team's test launches (1)" }).check();
    await expect(page.getByRole("link", { name: "RFTEST", exact: true }).first()).toBeVisible();
    await expect(page.getByText("Test launch, run by the TacForge team").first()).toBeVisible();
    await page.reload();
  }
  if (info.project.name === "1440") {
    const table = page.getByRole("table");
    await expect(table.getByRole("columnheader", { name: /^Minted/ })).toHaveAttribute("aria-sort", "descending");
    await expect(table.getByRole("columnheader", { name: /Price/ })).toHaveCount(0); // one fixed price: no column
    await table.getByRole("button", { name: /^Launch/ }).click();
    await expect(table.getByRole("row").nth(1)).toContainText("HERON"); // alphabetical first
    await page.reload(); // screenshot the default sort
  }
  await check(page, "01-launch-board", info.project.name);
});

test("mint page, minting", async ({ page }, info) => {
  await page.goto(await launchHref(page, "MOTH"));
  await expect(page.getByText(/Mint 10,000 MOTH for 0.25 TAC/)).toBeVisible();
  await expect(page.getByText(/Plus a 0\.0025 TAC fee \(1%\), which pays whoever sends the graduating mint/)).toBeVisible();
  await expect(page.getByText(/Tokens unlock at graduation/).first()).toBeVisible();
  await expect(page.getByRole("progressbar", { name: /MOTH mint progress/ })).toHaveAttribute("aria-valuenow", "212");
  await expect(page.getByText("Time left", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rug check" })).toBeVisible();
  await expect(page.getByText("Trading opens automatically when this launch sells out.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trading opens at sell-out" })).toBeDisabled();
  await check(page, "02-mint-page", info.project.name);
});

test("mint page, two mints from graduation", async ({ page }, info) => {
  await page.goto(await launchHref(page, "HERON"));
  await expect(page.getByText("2 mints left.", { exact: false })).toBeVisible();
  await check(page, "03-mint-page-near-graduation", info.project.name);
});

test("mint page, refunding", async ({ page }, info) => {
  await page.goto(await launchHref(page, "LNTN"));
  await expect(page.getByRole("heading", { name: "Refunds are open" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Trade" })).toHaveCount(0); // hidden during refunds
  await expect(page.getByRole("button", { name: /refund/i })).toBeVisible();
  await check(page, "04-mint-page-refunding", info.project.name);
});

test("token page after graduation", async ({ page }, info) => {
  await page.goto(await launchHref(page, "KTTL"));
  await expect(page.getByText("Price of 10,000 KTTL", { exact: true })).toBeVisible();
  await expect(page.getByText("TAC in the pool")).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("LP locked, read from the chain");
  await expect(page.getByRole("img", { name: /KTTL price for 10,000 tokens/ })).toBeVisible(); // from the seeded swaps
  await expect(page.getByRole("heading", { name: "Locked liquidity" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Trade" })).toBeVisible();
  await expect(page.getByText("TacForge takes 0% on trades; only Tacit's AMM pool fee applies.")).toBeVisible();
  await expect(page.locator("#trade-quote").getByText("0.30%")).toBeVisible(); // read from the pool
  await page.getByRole("button", { name: "1 TAC", exact: true }).click();
  await expect(page.locator("#trade-quote dd").first()).toContainText("KTTL"); // a live quote from the pool's reserves
  await expect(page.getByRole("button", { name: "Connect wallet to trade" })).toBeVisible();
  await expect(page.getByText("Experimental")).toHaveCount(0); // private swap is off without the flag
  const rug = page.locator("section.rug");
  await expect(rug.getByText("passed", { exact: true })).toHaveCount(5);
  await expect(rug.getByText("5/5 pass")).toBeVisible();
  await check(page, "05-token-page-graduated", info.project.name);
});

test("create launch: reserved names are hard-blocked", async ({ page }) => {
  await page.goto("/create");
  await page.getByLabel("Ticker", { exact: true }).fill("tac");
  await expect(page.getByRole("alert").filter({ hasText: "Reserved: the contract will reject this" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reserved name or ticker" })).toBeDisabled();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("create launch, with a lookalike warning", async ({ page }, info) => {
  await page.goto("/create");
  await expect(page.getByText("Total you pay now")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Tac1t Moon");
  await page.getByLabel("Ticker", { exact: true }).fill("ТАС"); // Cyrillic
  await expect(page.getByText(/reads as "Tacit"/)).toBeVisible();
  await expect(page.getByText(/Cyrillic/)).toBeVisible();
  await expect(page.getByRole("checkbox")).toBeVisible();
  await check(page, "06-create-launch", info.project.name);
});

test("a team test launch is labelled on its own page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("checkbox", { name: /Show the team's test launches/ }).filter({ visible: true }).first().check();
  const href = await page.locator("a", { hasText: /^RFTEST$/ }).filter({ visible: true }).first().getAttribute("href");
  await page.goto(href!);
  await expect(page.locator(".notice", { hasText: "Test launch, run by the TacForge team." })).toBeVisible();
});

test("treasury", async ({ page }, info) => {
  await page.goto("/treasury");
  await expect(page.getByText("0% to creators. 0% to the team.", { exact: true })).toBeVisible();
  await expect(page.getByText("118.5 TAC", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: /^Launch fee, / })).toHaveCount(6);
  await expect(page.getByRole("cell", { name: "Relayer surplus" })).toHaveCount(1);
  await expect(page.getByText(/everything else it earned is sent here and listed as .Relayer surplus./)).toBeVisible();
  await expect(page.getByRole("cell", { name: "Transfer in" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: /Mint fees/ })).toHaveCount(0); // mint fees are the graduation bounty, never here;
  await expect(page.getByRole("cell", { name: "Spend" })).toHaveCount(1);
  await expect(page.getByText("Safe multisig, 2 of 3 signers").first()).toBeVisible();
  await expect(page.locator(".signers li")).toHaveCount(3);
  await expect(page.locator(".danger")).toHaveCount(0);
  await check(page, "07-treasury", info.project.name);
});

test("docs and risks", async ({ page }, info) => {
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "Guarantees" })).toBeVisible();
  for (const g of ["G1", "G8", "G15"]) await expect(page.getByText(g, { exact: true })).toBeVisible();
  await expect(page.getByText("G16", { exact: true })).toBeVisible();
  await page.goto("/risks");
  await expect(page.getByText(/Tacit.s audits were AI-assisted/)).toBeVisible();
  await check(page, "08-docs-and-risks", info.project.name);
});

test("keyboard: skip link and nav reach the content", async ({ page }, info) => {
  test.skip(info.project.name !== "1440");
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => document.activeElement?.closest("main") !== null);
  expect(focused).toBe(true);
});

test("light theme board, chosen with the footer toggle and remembered", async ({ page }, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("button", { name: "Light theme" })).toHaveAttribute("aria-pressed", "true");
  await check(page, "09-launch-board-light", info.project.name);
});

test("security headers: never framed, no referrer, no sniffing", async ({ request }, info) => {
  test.skip(info.project.name !== "1440");
  for (const path of ["/", "/create", "/treasury"]) {
    const h = (await request.get(path)).headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-powered-by"]).toBeUndefined();
  }
});
