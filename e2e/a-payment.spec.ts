import { expect, test } from "@playwright/test";
import { parseEther } from "viem";
import { createJob, ethBalance, openAs, signAndClose, WALLETS } from "./helpers";

test("(a) create, fund, submit, approve and get paid", async ({ browser }) => {
  const client = await openAs(browser, "Client");
  const clientBefore = await ethBalance(WALLETS.Client!);

  const path = await createJob(client, {
    title: "Logo for a bicycle workshop",
    description: "A simple mark that works in one colour on a shop sign and on invoices.",
    milestones: [
      { title: "Three sketches", amount: "0.5", days: 7 },
      { title: "Final logo files", amount: "1.5", days: 14 },
    ],
    total: "2 ETH",
  });
  const spent = clientBefore - (await ethBalance(WALLETS.Client!));
  expect(spent).toBeGreaterThanOrEqual(parseEther("2"));
  expect(spent).toBeLessThan(parseEther("2.01"));

  // The freelancer finds the job through the search and applies.
  const freelancer = await openAs(browser, "Freelancer", "/jobs");
  await freelancer.getByLabel("Search").fill("bicycle");
  await expect(freelancer.getByText("1 job matches your filters")).toBeVisible();
  await freelancer.getByRole("link", { name: "Logo for a bicycle workshop" }).click();
  await freelancer
    .getByLabel("Message to the client")
    .fill("I draw marks for small shops. Samples are on my site.");
  await freelancer.getByRole("button", { name: "Apply" }).click();
  await signAndClose(freelancer, {
    title: "Apply for this job",
    moves: [],
    confirm: "Send application",
    success: "The client can now see your application.",
  });

  await expect(client.getByText("I draw marks for small shops.")).toBeVisible();
  await client.getByRole("button", { name: "Invite", exact: true }).click();
  await signAndClose(client, {
    title: "Invite this freelancer",
    moves: [],
    confirm: "Send invitation",
    success: "The invitation is out.",
  });

  await freelancer.getByRole("button", { name: "Accept job" }).click();
  await signAndClose(freelancer, {
    title: "Accept this job",
    moves: [],
    confirm: "Accept job",
    success: "The job is yours.",
  });

  // First milestone: delivered with a file, whose fingerprint the client checks.
  const file = {
    name: "sketches.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("three sketches, version 1"),
  };
  await freelancer.getByRole("button", { name: "Deliver work" }).first().click();
  await freelancer.getByLabel("Link to your work").fill("https://example.com/sketches");
  await freelancer.getByLabel("File (optional)").setInputFiles(file);
  await freelancer.getByRole("button", { name: "Review delivery" }).click();
  await signAndClose(freelancer, {
    title: "Deliver “Three sketches”",
    moves: [],
    confirm: "Deliver work",
    success: "Your work is delivered",
  });

  await expect(client.getByRole("link", { name: /example\.com\/sketches/ })).toBeVisible();
  await client.getByText("Check a file against the delivery").click();
  await client.getByLabel(/Choose the file you downloaded/).setInputFiles(file);
  await expect(client.getByText("This is exactly the file that was delivered.")).toBeVisible();
  await client
    .getByLabel(/Choose the file you downloaded/)
    .setInputFiles({ ...file, buffer: Buffer.from("something else") });
  await expect(client.getByText("This is not the file that was delivered.")).toBeVisible();

  await client.getByRole("button", { name: "Approve and pay 0.5 ETH" }).click();
  await signAndClose(client, {
    title: "Approve “Three sketches”",
    moves: ["0.495 ETH", "0.005 ETH", "the platform (fee)"],
    confirm: "Approve and pay",
    success: "“Three sketches” is approved",
  });

  // Second milestone, delivered as a link only.
  await freelancer.getByRole("button", { name: "Deliver work" }).click();
  await freelancer.getByLabel("Link to your work").fill("https://example.com/final-logo");
  await freelancer.getByRole("button", { name: "Review delivery" }).click();
  await signAndClose(freelancer, {
    title: "Deliver “Final logo files”",
    moves: [],
    confirm: "Deliver work",
    success: "Your work is delivered",
  });

  // The freelancer opens the withdrawal while only the first payment is there. The client approves the second one
  // meanwhile, so the app must show the new amount and ask again before anything is signed.
  await expect(freelancer.getByRole("heading", { name: "Ready to withdraw" })).toBeVisible();
  await freelancer.getByRole("button", { name: "Withdraw", exact: true }).click();
  const withdrawal = freelancer.getByRole("dialog", { name: "Withdraw your money" });
  await expect(withdrawal.getByRole("region", { name: "Money that moves" })).toContainText("0.495 ETH");
  await client.getByRole("button", { name: "Approve and pay 1.5 ETH" }).click();
  await signAndClose(client, {
    title: "Approve “Final logo files”",
    moves: ["1.485 ETH", "0.015 ETH"],
    confirm: "Approve and pay",
    success: "“Final logo files” is approved",
  });
  const before = await ethBalance(WALLETS.Freelancer!);
  await withdrawal.getByRole("button", { name: "Withdraw 0.495 ETH" }).click();
  await expect(withdrawal.getByText("The amount changed while this window was open.")).toBeVisible();
  expect(await ethBalance(WALLETS.Freelancer!)).toBe(before);

  // Now both payments are collected at once. The chain has the last word on the amount.
  await signAndClose(freelancer, {
    title: "Withdraw your money",
    moves: ["1.98 ETH", "to your wallet"],
    confirm: "Withdraw 1.98 ETH",
    success: "1.98 ETH is on its way out of the escrow and confirmed.",
  });
  const received = (await ethBalance(WALLETS.Freelancer!)) - before;
  expect(received).toBeGreaterThan(parseEther("1.979"));
  expect(received).toBeLessThanOrEqual(parseEther("1.98"));
  await expect(freelancer.getByText("Completed", { exact: true })).toBeVisible();

  // Both sides can rate once, and the rating reaches the public profile.
  await client.getByRole("radio", { name: "5 out of 5 stars" }).check({ force: true });
  await client.getByLabel("Comment (optional)").fill("Fast, and the files were complete.");
  await client.getByRole("button", { name: "Rate", exact: true }).click();
  await signAndClose(client, {
    title: "Rate this job",
    moves: [],
    confirm: "Publish rating",
    success: "Your rating is published.",
  });
  await expect(client.getByRole("button", { name: "Rate", exact: true })).toBeHidden();
  await client.goto(`/profile/${WALLETS.Freelancer}`);
  await expect(client.getByText("Fast, and the files were complete.")).toBeVisible();
  await expect(client.getByText("5.0", { exact: true })).toBeVisible();

  // A reload keeps the wallet connected and shows the final state.
  await freelancer.goto(path);
  await expect(freelancer.getByText("2 milestones: 2 paid")).toBeVisible();
  await expect(freelancer.getByRole("banner").getByRole("button", { name: "Freelancer" })).toBeVisible();

  await client.context().close();
  await freelancer.context().close();
});
