import { defineConfig, devices } from "@playwright/test";

const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "e2e",
  outputDir: ".logs/test-results",
  // All tests share one chain and one pool of jurors, so they run one after another.
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI,
  // No retries: a transaction flow that only passes the second time is a bug.
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: CI ? [["list"], ["html", { outputFolder: ".logs/playwright-report", open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:3100",
    // A click on something that never appears fails here, with its name, and not at the end of the whole test.
    actionTimeout: 30_000,
    // Windows always has Edge, so nobody has to download a browser there. Elsewhere: playwright install chromium.
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" && !CI ? "msedge" : undefined),
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // Fresh chain, contracts, jurors, indexer and the production build of the web app.
    command: "node scripts/stack.mjs --e2e",
    // Printed when every part is ready, including the indexer.
    wait: { stdout: /TrustLance is running/ },
    timeout: 300_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    stdout: "pipe",
  },
});
