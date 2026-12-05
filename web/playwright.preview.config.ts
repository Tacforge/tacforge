import { defineConfig } from "@playwright/test";

/** PREVIEW=1 site: every page, light and dark, desktop and mobile. No chain needed. Runs the preview build on port 3300. */
export default defineConfig({
  testDir: "e2e-preview",
  timeout: 90_000,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: process.env.PREVIEW_BASE_URL ?? "http://localhost:3300", reducedMotion: "reduce" },
  webServer: process.env.PREVIEW_BASE_URL ? undefined : {
    command: "PREVIEW=1 NEXT_DIST_DIR=.next-preview pnpm start --port 3300", url: "http://localhost:3300/docs", reuseExistingServer: true, timeout: 120_000,
  },
  projects: [
    { name: "1440-light", use: { viewport: { width: 1440, height: 900 } } },
    { name: "1440-dark", use: { viewport: { width: 1440, height: 900 } } },
    { name: "375-light", use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    { name: "375-dark", use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
});
