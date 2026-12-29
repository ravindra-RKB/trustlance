import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

/**
 * The two main flows against the development server that `pnpm dev` starts. React behaves differently there: it
 * runs every effect twice, which once closed each confirmation dialog right after it had opened.
 */
export default defineConfig({
  ...base,
  testMatch: ["a-payment.spec.ts", "b-dispute.spec.ts"],
  // Every page is compiled when it is first opened, which took over two minutes on a computer under full load.
  timeout: 900_000,
  expect: { timeout: 90_000 },
  use: { ...base.use, actionTimeout: 90_000, navigationTimeout: 300_000 },
  webServer: { ...base.webServer, command: "node scripts/stack.mjs --e2e --dev" } as typeof base.webServer,
});
