import { readFile } from "node:fs/promises";
import type { JobListResponse, StatsResponse } from "../indexer/src/api/types";
import { expect, type Page, test } from "@playwright/test";
import { type Address, formatEther, parseAbi, parseEther } from "viem";
import { api, chain, createJob, openAs, sign, signAndClose, WALLETS } from "./helpers";

const RPC = "http://127.0.0.1:18545/**";
const bell = (page: Page) => page.getByRole("button", { name: /^Your turn/ });

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}

test("a template, a divided budget and a saved draft become a funded job", async ({ browser }) => {
  const client = await openAs(browser, "Client", "/jobs/new");
  await client.getByRole("button", { name: "Logo", exact: true }).click();
  await client.getByLabel("Title").fill("Logo for a tea shop");
  await client.getByRole("button", { name: "Continue" }).click();
  await expect(client.getByText("Replace [name] and [what it does] with your own words.")).toBeVisible();
  await client.getByLabel("Description").fill("A logo for Leaf, a small tea shop. SVG and PNG files.");
  await expect(client.getByRole("group", { name: "Templates" })).toBeHidden();

  // The draft survives a reload, including the milestones of the template.
  await client.reload();
  await expect(client.getByText("This is the draft you started earlier.")).toBeVisible();
  await expect(client.getByLabel("Title")).toHaveValue("Logo for a tea shop");
  await client.getByRole("button", { name: "Continue" }).click();

  await client.getByLabel("Whole budget in ETH").fill("0.7777777");
  await client.getByRole("button", { name: "Divide" }).click();
  // 40/60, the first part cut to four decimals. The last one takes the rest, so nothing gets lost.
  await expect(client.getByLabel("Amount in ETH").nth(0)).toHaveValue("0.3111");
  await expect(client.getByLabel("Amount in ETH").nth(1)).toHaveValue("0.4666777");
  await client.getByRole("button", { name: "Continue" }).click();
  await client.getByRole("button", { name: "Continue" }).click();
  await client.getByRole("button", { name: /^Fund with/ }).click();
  const done = await sign(client, {
    title: "Fund this job",
    moves: ["0.7777 ETH"],
    confirm: "Lock 0.7777 ETH",
    success: "Your job is live",
  });
  await done.getByRole("link", { name: "Open the job" }).click();
  await client.waitForURL(/\/jobs\/0x/);
  const escrow = new URL(client.url()).pathname.split("/").pop() as Address;
  expect(await chain.getBalance({ address: escrow })).toBe(parseEther("0.7777777"));

  await client.goto("/jobs/new");
  await expect(client.getByLabel("Title")).toHaveValue("");
  await client.context().close();
});

test("the bell leads to the next step, and deadlines go to a calendar", async ({ browser }) => {
  const client = await openAs(browser, "Client");
  const path = await createJob(client, {
    title: "Job for the bell, with a comma",
    description: "The freelancer is invited and has to find this job through the bell.",
    milestones: [
      { title: "First half", amount: "0.5", days: 5 },
      { title: "Second half", amount: "0.5", days: 9 },
    ],
    invite: WALLETS.Freelancer,
    total: "1 ETH",
  });

  const freelancer = await openAs(browser, "Freelancer");
  await expect(bell(freelancer)).toHaveAccessibleName(/Your turn: \d+ things? to do/);
  await bell(freelancer).click();
  const panel = freelancer.getByRole("region", { name: "Your turn" });
  await expect(panel).toBeVisible();
  await freelancer.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(bell(freelancer)).toBeFocused();
  await freelancer.keyboard.press("Enter");
  await panel.getByRole("link", { name: /Job for the bell.*Accept the job to start/ }).click();
  await freelancer.waitForURL(`**${path}`);
  await expect(panel).toBeHidden();

  await freelancer.getByRole("button", { name: "Accept job" }).click();
  await signAndClose(freelancer, {
    title: "Accept this job",
    moves: [],
    confirm: "Accept job",
    success: "The job is yours.",
  });
  const calendar = await download(freelancer, "Add deadlines to calendar");
  expect(calendar.name).toMatch(/^trustlance-job-\d+\.ics$/);
  expect(calendar.text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  const unfolded = calendar.text.replaceAll("\r\n ", "");
  expect(unfolded).toContain("SUMMARY:Deadline: First half (Job for the bell\\, with a comma)");
  expect(unfolded).toContain(path);
  for (const line of calendar.text.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);

  await bell(freelancer).click();
  await expect(panel.getByRole("link", { name: /Deliver “First half”/ })).toBeVisible();
  await client.context().close();
  await freelancer.context().close();
});

test("statement and payment table show what the contract paid", async ({ browser }) => {
  const { items } = await api<JobListResponse>(
    `/api/jobs?freelancer=${WALLETS.Freelancer}&status=completed&limit=100`,
  );
  const job = items.find((item) => item.milestones.some((milestone) => milestone.state === "Approved"))!;
  expect(job, "test (a) finishes a job with an approved milestone").toBeTruthy();

  // The index calculates the fee itself, so it is compared with the events of the escrow contract.
  const credited = await chain.getLogs({
    address: job.id,
    event: parseAbi(["event Credited(address indexed account, uint256 amount)"])[0],
    fromBlock: 0n,
  });
  const paid = credited
    .filter(({ args }) => args.account === job.freelancer)
    .reduce((sum, { args }) => sum + args.amount!, 0n);
  const indexed = job.milestones.reduce((sum, { toFreelancer }) => sum + BigInt(toFreelancer ?? 0), 0n);
  expect(indexed).toBe(paid);

  const freelancer = await openAs(browser, "Freelancer", `/jobs/${job.id}`);
  await freelancer.getByRole("link", { name: "Payment statement" }).click();
  await expect(freelancer.getByRole("heading", { level: 1, name: "Payment statement" })).toBeVisible();
  const first = job.milestones.find(({ settledTx }) => settledTx)!;
  await expect(freelancer.getByText(`Transaction ${first.settledTx}`)).toBeVisible();

  // On paper only the statement is left.
  await freelancer.emulateMedia({ media: "print" });
  await expect(freelancer.getByRole("banner")).toBeHidden();
  await expect(freelancer.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await expect(freelancer.getByRole("heading", { level: 1 })).toBeVisible();
  await freelancer.emulateMedia({ media: null });

  await freelancer.goto("/dashboard/freelancer");
  const table = await download(freelancer, "Download as CSV");
  expect(table.name).toBe("trustlance-freelancer-payments.csv");
  const lines = table.text.trim().split("\r\n");
  const settled = (
    await api<JobListResponse>(`/api/jobs?freelancer=${WALLETS.Freelancer}&limit=100`)
  ).items.flatMap((item) => item.milestones.filter(({ settledAt }) => settledAt));
  expect(lines).toHaveLength(settled.length + 1);
  expect(table.text).toContain(first.settledTx!);
  await freelancer.context().close();
});

test("the proof of funds agrees with the chain and reports a missing amount", async ({ page }) => {
  const { items, total } = await api<JobListResponse>("/api/jobs?limit=100");
  const stats = await api<StatsResponse>("/api/stats");
  expect(total).toBe(stats.jobs);

  // The totals of the index against the contracts themselves.
  const locked = await Promise.all(
    items
      .filter((job) => job.token === null)
      .map((job) =>
        chain.readContract({
          address: job.id,
          abi: parseAbi(["function lockedAmount() view returns (uint256)"]),
          functionName: "lockedAmount",
        }),
      ),
  );
  const eth = stats.volumes.find(({ token }) => token === null)!;
  expect(BigInt(eth.locked)).toBe(locked.reduce((sum, amount) => sum + amount, 0n));
  for (const { total, locked, toFreelancers, toClients, fees } of stats.volumes) {
    expect(BigInt(locked) + BigInt(toFreelancers) + BigInt(toClients) + BigInt(fees)).toBe(BigInt(total));
    expect(BigInt(fees)).toBeGreaterThanOrEqual(0n);
  }

  await page.goto("/");
  await page.getByRole("link", { name: "See the proof of funds" }).click();
  await expect(
    page.getByRole("heading", { name: `All ${items.length} contracts hold at least what they owe` }),
  ).toBeVisible();
  const target = items.find((job) => job.token === null && job.status === "open")!;
  const row = page.getByRole("row", { name: new RegExp(target.title) });
  await expect(row).toContainText(`${formatEther(BigInt(target.total)).slice(0, 6)} ETH`);
  await expect(row).toContainText("Covered");

  // The node now claims that this contract is empty.
  await page.route(RPC, async (route) => {
    const body = route.request().postDataJSON() as { id: number; method: string; params: string[] };
    const isTarget =
      body.method === "eth_getBalance" && body.params[0]?.toLowerCase() === target.id.toLowerCase();
    return isTarget
      ? route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: "0x0" } })
      : route.continue();
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "1 contract does not hold enough" })).toBeVisible();
  await expect(row).toContainText("Too little");
});
