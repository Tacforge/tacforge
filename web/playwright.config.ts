import { defineConfig } from "@playwright/test";

/** Needs the local fork (`pnpm dev:chain`). Runs the production build on port 3200. */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3200", colorScheme: "light", reducedMotion: "reduce" },
  webServer: { command: "pnpm start --port 3200", url: "http://localhost:3200/docs", reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "375", use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
});
