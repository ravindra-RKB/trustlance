import { readFileSync } from "node:fs";
import { type Browser, expect, type Page } from "@playwright/test";
import { type Address, createPublicClient, erc20Abi, http } from "viem";

const API = "http://127.0.0.1:42169";

/** Read when needed: the file is written by the web server command, after the tests are loaded. */
const deployment = () =>
  JSON.parse(readFileSync(".logs/e2e-deployments/31337.json", "utf8")) as { stablecoin: Address };

export const chain = createPublicClient({ transport: http("http://127.0.0.1:18545"), pollingInterval: 200 });

export const WALLETS: Record<string, Address> = {
  Client: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  Freelancer: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  "Juror 1": "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  "Juror 2": "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  "Juror 3": "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  "Juror 4": "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
  "Juror 5": "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
};

/** Balances are read from the chain, so a test cannot pass because of a wrong number on the page. */
export const ethBalance = (address: Address) => chain.getBalance({ address });
export const usdBalance = (address: Address) =>
  chain.readContract({
    address: deployment().stablecoin,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [address],
  });

export async function api<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as T;
}

/** Opens the app in its own browser profile with one of the demo wallets connected. */
export async function openAs(browser: Browser, wallet: string, path = "/"): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  // React hands a crash inside a component to the error page and only logs it, so the log counts too.
  page.on("console", (message) => {
    if (message.type() === "error" && /^\w*Error\b/.test(message.text())) problems.push(message.text());
  });
  context.on("close", () => expect(problems, `script errors for ${wallet}`).toEqual([]));

  await page.goto(path);
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: `Demo: ${wallet}`, exact: true }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: wallet })).toBeVisible();
  return page;
}

/** Checks what the dialog promises, signs, and waits until the app reports success. */
export async function sign(
  page: Page,
  { title, moves, confirm, success }: { title: string; moves: string[]; confirm: string; success: string },
) {
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  const money = dialog.getByRole("region", { name: "Money that moves" });
  if (moves.length === 0) await expect(money).toContainText("None.");
  for (const move of moves) await expect(money).toContainText(move);
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
  const done = page.getByRole("dialog", { name: "Done" });
  await expect(done).toContainText(success, { timeout: 45_000 });
  return done;
}

export async function signAndClose(page: Page, step: Parameters<typeof sign>[1]) {
  const done = await sign(page, step);
  await done.getByRole("button", { name: "Close" }).click();
  await expect(done).toBeHidden();
}

export async function dateInDays(days: number): Promise<string> {
  const { timestamp } = await chain.getBlock();
  return new Date((Number(timestamp) + days * 86_400) * 1000).toISOString().slice(0, 10);
}

export type NewJob = {
  title: string;
  description: string;
  currency?: "eth" | "usd";
  milestones: { title: string; amount: string; days: number }[];
  invite?: Address;
  total: string;
};

/** Fills in the wizard and funds the job. Returns the path of the new job page. */
export async function createJob(page: Page, job: NewJob): Promise<string> {
  await page.goto("/jobs/new");
  await page.getByLabel("Title").fill(job.title);
  await page.getByLabel("Category").selectOption("Design");
  await page.getByLabel("Description").fill(job.description);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Milestones" })).toBeFocused();
  await page.getByLabel("Pay in").selectOption(job.currency ?? "eth");
  for (const [index, milestone] of job.milestones.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Add a milestone" }).click();
    const group = page.getByRole("group", { name: `Milestone ${index + 1}` });
    await group.getByLabel("What is delivered").fill(milestone.title);
    await group.getByLabel(/^Amount in/).fill(milestone.amount);
    await group.getByLabel("Deadline").fill(await dateInDays(milestone.days));
  }
  await page.getByRole("button", { name: "Continue" }).click();

  if (job.invite) {
    await page.getByRole("radio", { name: /Invite someone I know/ }).check();
    await page.getByLabel("Freelancer's wallet address").fill(job.invite);
  }
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: `Fund with ${job.total}` }).click();
  const done = await sign(page, {
    title: "Fund this job",
    moves: [job.total, "from your wallet to the escrow contract"],
    confirm: `Lock ${job.total}`,
    success: "Your job is live",
  });
  await done.getByRole("link", { name: "Open the job" }).click();
  await page.waitForURL(/\/jobs\/0x/);
  await expect(page.getByRole("heading", { level: 1, name: job.title })).toBeVisible();
  return new URL(page.url()).pathname;
}
