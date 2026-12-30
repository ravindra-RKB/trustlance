// Takes the README screenshots from the running app. Start it first with: pnpm build && pnpm preview
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { ROOT } from "./lib/foundry.mjs";

const WEB = process.env.WEB_URL || "http://localhost:3000";
const API = process.env.API_URL || "http://127.0.0.1:42069";
const target = path.join(ROOT, "docs/screenshots");
await mkdir(target, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
});

async function open({ wallet, theme = "light", width = 1280, height = 860 }) {
  const context = await browser.newContext({ colorScheme: theme, viewport: { width, height } });
  const page = await context.newPage();
  if (wallet) {
    await page.goto(WEB);
    await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
    await page.getByRole("button", { name: `Demo: ${wallet}`, exact: true }).click();
    await page.getByRole("banner").getByRole("button", { name: wallet }).waitFor();
  }
  return page;
}

async function shoot(page, url, name, { fullPage = false, prepare } = {}) {
  await page.goto(`${WEB}${url}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"));
  await prepare?.(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(target, `${name}.png`), fullPage });
  console.log(`${name}.png`);
}

const { items: jobs } = await (await fetch(`${API}/api/jobs?limit=100`)).json();
const { items: cases } = await (await fetch(`${API}/api/disputes`)).json();
const job = jobs.find((item) => item.status === "active" && item.demo);
const finished = jobs.find((item) => item.status === "completed" && item.demo);
const dispute = cases.find((item) => item.demo);

const visitor = await open({});
await shoot(visitor, "/", "landing", {
  prepare: (page) => page.getByRole("button", { name: "Disagree" }).click(),
});
await shoot(visitor, "/jobs", "jobs");
await shoot(visitor, "/profile/0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", "profile");
await shoot(visitor, "/proof", "proof");
await shoot(visitor, `/jobs/${finished.id}/receipt`, "statement");

const client = await open({ wallet: "Client" });
await shoot(client, `/jobs/${job.id}`, "job");
await shoot(client, `/jobs/${job.id}`, "sign", {
  prepare: async (page) => {
    await page.getByRole("button", { name: /^Approve and pay/ }).click();
    await page.getByText(/about [\d.<]+ ETH/).waitFor();
  },
});
await shoot(client, "/dashboard/client", "dashboard");

const night = await open({ theme: "dark" });
await shoot(night, `/jury/${dispute.id}`, "case-dark");

const phone = await open({ width: 390, height: 844, theme: "dark" });
await shoot(phone, `/jobs/${job.id}`, "phone-dark");

await browser.close();
process.exit(0);
