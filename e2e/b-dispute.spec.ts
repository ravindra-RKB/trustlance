import { expect, type Page, test } from "@playwright/test";
import { parseEther, parseUnits } from "viem";
import type { DisputeListResponse } from "../indexer/src/api/types.ts";
import { api, createJob, ethBalance, openAs, signAndClose, usdBalance, WALLETS } from "./helpers";

test("(b) dispute, vote, reveal and payout", async ({ browser }) => {
  // Paid in a token, so this flow also covers the approval step.
  const client = await openAs(browser, "Client");
  const jobPath = await createJob(client, {
    title: "Translate a camera manual",
    description: "Translate 40 pages from German to English. Every page and every caption, in one document.",
    currency: "usd",
    milestones: [{ title: "Complete translation", amount: "800", days: 10 }],
    invite: WALLETS.Freelancer,
    total: "800 mUSD",
  });
  const afterFunding = await usdBalance(WALLETS.Client!);

  const freelancer = await openAs(browser, "Freelancer", jobPath);
  await freelancer.getByRole("button", { name: "Accept job" }).click();
  await signAndClose(freelancer, {
    title: "Accept this job",
    moves: [],
    confirm: "Accept job",
    success: "The job is yours.",
  });
  await freelancer.getByRole("button", { name: "Deliver work" }).click();
  await freelancer.getByLabel("Link to your work").fill("https://example.com/manual-en");
  await freelancer.getByRole("button", { name: "Review delivery" }).click();
  await signAndClose(freelancer, {
    title: "Deliver “Complete translation”",
    moves: [],
    confirm: "Deliver work",
    success: "Your work is delivered",
  });

  await client.getByRole("button", { name: "Open a dispute" }).click();
  await client
    .getByLabel("What is wrong with the work?")
    .fill("Pages 21 to 40 are missing from the document.");
  await client.getByRole("button", { name: "Review dispute" }).click();
  await signAndClose(client, {
    title: "Dispute “Complete translation”",
    moves: ["0.01 ETH", "to the jurors, as their fee"],
    confirm: "Open dispute",
    success: "The dispute is open.",
  });

  await freelancer.getByRole("button", { name: "Add a statement" }).click();
  await freelancer
    .getByLabel("Your statement for the jurors")
    .fill("The source file I received ended at page 20.");
  await freelancer.getByRole("button", { name: "Publish statement" }).click();
  await signAndClose(freelancer, {
    title: "Add a statement for the jurors",
    moves: [],
    confirm: "Publish statement",
    success: "The jurors can read your statement now.",
  });

  await client.getByRole("link", { name: /Open dispute case/ }).click();
  await client.waitForURL(/\/jury\/\d+/);
  const casePath = new URL(client.url()).pathname;
  await expect(client.getByText("The source file I received ended at page 20.")).toBeVisible();
  await client.getByRole("button", { name: "Draw jurors" }).click();
  await signAndClose(client, {
    title: "Draw the jurors",
    moves: [],
    confirm: "Draw jurors",
    success: "The jurors are drawn",
  });

  // The draw is random, so the test asks the indexer which three of the five jurors were picked.
  const { items } = await api<DisputeListResponse>("/api/disputes");
  const drawn = items.find((item) => casePath.endsWith(`/${item.id}`))!.jurors.map(({ juror }) => juror);
  expect(new Set(drawn).size).toBe(3);
  expect(drawn).not.toContain(WALLETS.Client);
  expect(drawn).not.toContain(WALLETS.Freelancer);
  const names = drawn.map((juror) => Object.keys(WALLETS).find((name) => WALLETS[name] === juror)!);

  // Two jurors vote for the client and one for the freelancer.
  const jurors: Page[] = [];
  for (const [index, name] of names.entries()) {
    const page = await openAs(browser, name, casePath);
    const side = index < 2 ? "client" : "freelancer";
    await page
      .getByRole("radio", { name: index < 2 ? "No, refund the client" : "Yes, pay the freelancer" })
      .check();
    await page.getByRole("button", { name: "Cast hidden vote" }).click();
    await expect(page.getByRole("dialog")).toContainText(`You vote for the ${side}.`);
    await signAndClose(page, {
      title: "Cast your hidden vote",
      moves: [],
      confirm: "Cast hidden vote",
      success: "Your vote is sealed.",
    });
    jurors.push(page);
  }
  // Nobody has revealed yet, so no page may show a result.
  await expect(client.getByText("Sealed vote is in")).toHaveCount(3);

  for (const page of jurors) {
    await page.getByRole("button", { name: "Reveal vote" }).click();
    await signAndClose(page, {
      title: "Reveal your vote",
      moves: [],
      confirm: "Reveal vote",
      success: "Your vote counts.",
    });
  }

  await client.getByRole("button", { name: "Close case and release money" }).click();
  await signAndClose(client, {
    title: "Close this case",
    moves: ["800 mUSD"],
    confirm: "Close case",
    success: "The case is closed and the money is released.",
  });
  await expect(client.getByRole("heading", { name: "The jurors sided with the client" })).toBeVisible();
  await expect(client.getByText("2 for the client, 1 for the freelancer.")).toBeVisible();

  // Payout: the client gets the full 800 mUSD back, and the majority shares the case fee.
  await client.goto(jobPath);
  await client.getByRole("button", { name: "Withdraw", exact: true }).click();
  await signAndClose(client, {
    title: "Withdraw your money",
    moves: ["800 mUSD", "to your wallet"],
    confirm: "Withdraw 800 mUSD",
    success: "800 mUSD is on its way out of the escrow and confirmed.",
  });
  expect((await usdBalance(WALLETS.Client!)) - afterFunding).toBe(parseUnits("800", 6));

  const winner = jurors[0]!;
  const before = await ethBalance(WALLETS[names[0]!]!);
  await winner.goto("/jury");
  await winner.getByRole("button", { name: "Withdraw 0.005 ETH" }).click();
  await signAndClose(winner, {
    title: "Withdraw your court balance",
    moves: ["0.005 ETH"],
    confirm: "Withdraw 0.005 ETH",
    success: "0.005 ETH is in your wallet.",
  });
  const earned = (await ethBalance(WALLETS[names[0]!]!)) - before;
  expect(earned).toBeGreaterThan(parseEther("0.0045"));
  expect(earned).toBeLessThanOrEqual(parseEther("0.005"));

  await Promise.all([client, freelancer, ...jurors].map((page) => page.context().close()));
});
