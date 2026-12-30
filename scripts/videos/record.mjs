// Plays two real flows in the running app and saves one picture per step for the README films.
// Start the app first: pnpm build && pnpm preview. Then: node scripts/videos/record.mjs
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { formatUnits } from "viem";
import { ROOT } from "../lib/foundry.mjs";
import { PERSONAS } from "../lib/personas.mjs";

const WEB = process.env.WEB_URL || "http://localhost:3000";
const API = process.env.API_URL || "http://127.0.0.1:42069";
const only = process.argv[2];

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
});
const api = async (url) => (await fetch(`${API}${url}`)).json();

async function open(wallet, url) {
  const context = await browser.newContext({
    colorScheme: "light",
    viewport: { width: 1104, height: 660 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  await page.goto(`${WEB}${url}`);
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: `Demo: ${wallet}`, exact: true }).click();
  await page.getByRole("banner").getByRole("button", { name: wallet }).waitFor();
  return page;
}

/** Collects the pictures of one film. The amounts below the picture are read from the indexer each time. */
async function film(name) {
  const folder = path.join(ROOT, ".logs/videos", name);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const shots = [];
  let job = null;
  let empty = "0";

  async function meter() {
    if (!job) return { locked: empty, freelancer: empty, client: empty };
    const { token, milestones } = await api(`/api/jobs/${job}`);
    const text = (pick) => {
      const sum = milestones.reduce((total, milestone) => total + BigInt(pick(milestone) ?? 0), 0n);
      return token ? `${formatUnits(sum, 6)} mUSD` : `${formatUnits(sum, 18)} ETH`;
    };
    return {
      locked: text(({ settledAt, amount }) => (settledAt ? 0 : amount)),
      freelancer: text(({ toFreelancer }) => toFreelancer),
      client: text(({ toClient }) => toClient),
    };
  }

  return {
    /** The job whose money is counted from now on. `none` is shown before it exists. */
    follow: (address) => (job = address),
    startWith: (none) => (empty = none),
    async show(page, who, caption, { at, press = false, length = 2, zoom = 1.25, ring = true } = {}) {
      await page.waitForFunction(() => !document.querySelector(".animate-pulse"));
      if (at) {
        await at.waitFor();
        await at.evaluate((element) => element.scrollIntoView({ block: "center" }));
      }
      await page.waitForTimeout(350);
      const image = `${String(shots.length).padStart(2, "0")}.png`;
      const box = at ? await at.boundingBox() : null;
      await page.screenshot({ path: path.join(folder, image) });
      const { locked, freelancer, client } = await meter();
      shots.push({
        who,
        caption,
        image,
        box,
        press,
        length,
        zoom,
        ring,
        meter: [
          ["locked in the contract", locked],
          ["to the freelancer", freelancer],
          ["back to the client", client],
        ],
      });
      console.log(`${name} ${image} ${who}: ${caption}`);
      if (press) await at.click();
    },
    save: () => writeFile(path.join(folder, "shots.json"), JSON.stringify(shots, null, 2)),
  };
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
/** The success screen of a transaction. The indexer has the new state as soon as it is visible. */
const done = (page) => page.getByRole("dialog", { name: "Done" });
const close = (page) => done(page).getByRole("button", { name: "Close" }).click();
async function signQuietly(page, confirm) {
  await page.getByRole("dialog").getByRole("button", { name: confirm, exact: true }).click();
  await done(page).waitFor();
  await close(page);
}

async function payment() {
  const { show, follow, startWith, save } = await film("payment");
  startWith("0 ETH");
  const client = await open("Client", "/jobs/new");
  await client.getByLabel("Title").fill("Logo for a bicycle workshop");
  await show(client, "Client", "Describe the job, or start with a template.", {
    at: button(client, "Logo"),
    press: true,
  });
  await client
    .getByLabel("Description")
    .fill("A simple mark for a shop sign and for invoices. SVG and PNG files in colour and in black.");
  await button(client, "Continue").click();
  await client.getByLabel("Whole budget in ETH").fill("2");
  await button(client, "Divide").click();
  await show(client, "Client", "Split the budget into milestones.", {
    at: button(client, "Divide"),
    length: 1.8,
    zoom: 1,
  });
  await button(client, "Continue").click();
  await client.getByRole("radio", { name: /Invite someone I know/ }).check();
  await client.getByLabel("Freelancer's wallet address").fill(PERSONAS.freelancer);
  await button(client, "Continue").click();
  await show(client, "Client", "Every milestone has its own amount and deadline.", {
    at: button(client, "Fund with 2 ETH"),
    press: true,
    length: 2.4,
    zoom: 1,
  });
  await client.getByText(/about [\d.<]+ ETH/).waitFor();
  await show(client, "Client", "Before you sign, you read in plain words what happens.", {
    at: button(client, "Lock 2 ETH"),
    press: true,
    length: 3,
    zoom: 1,
  });
  await done(client).getByRole("link", { name: "Open the job" }).click();
  await client.waitForURL(/\/jobs\/0x/);
  const url = new URL(client.url()).pathname;
  follow(url.split("/").pop());
  await show(client, "Client", "All the money is now locked in a contract for this one job.", {
    length: 2.6,
  });

  const freelancer = await open("Freelancer", "/jobs");
  await freelancer.getByRole("button", { name: /^Your turn: \d/ }).click();
  await show(freelancer, "Freelancer", "The freelancer sees the invitation.", {
    at: freelancer.getByRole("region", { name: "Your turn" }).getByRole("link", { name: /bicycle.*invited/ }),
    press: true,
  });
  await freelancer.waitForURL(`**${url}`);
  await show(freelancer, "Freelancer", "The money is already there, so work can start.", {
    at: button(freelancer, "Accept job"),
    press: true,
    length: 2.2,
  });
  await signQuietly(freelancer, "Accept job");
  await button(freelancer, "Deliver work").first().click();
  await freelancer.getByLabel("Link to your work").fill("https://example.com/bicycle-logo");
  await show(freelancer, "Freelancer", "Hand in the first milestone with a link.", {
    at: button(freelancer, "Review delivery"),
    press: true,
    length: 2.2,
  });
  await signQuietly(freelancer, "Deliver work");

  const approve = client.getByRole("button", { name: /^Approve and pay 0\.8 ETH/ });
  await show(client, "Client", "The client checks the work and approves it.", {
    at: approve,
    press: true,
    length: 2.2,
  });
  await client.getByText(/about [\d.<]+ ETH/).waitFor();
  await show(client, "Client", "The dialog shows who gets how much.", {
    at: client.getByRole("dialog").getByRole("button", { name: "Approve and pay", exact: true }),
    press: true,
    length: 2.8,
    zoom: 1,
  });
  await done(client).waitFor();
  await close(client);
  await show(freelancer, "Freelancer", "The payment arrives at once. The rest stays locked.", {
    at: button(freelancer, "Withdraw"),
    press: true,
    length: 2.6,
  });
  await freelancer
    .getByRole("dialog")
    .getByRole("button", { name: /^Withdraw 0/ })
    .click();
  await done(freelancer).waitFor();
  await show(freelancer, "Freelancer", "One signature, and it is in the freelancer's wallet.", { length: 2 });
  await close(freelancer);
  await freelancer.evaluate(() => window.scrollTo(0, 0));
  await show(freelancer, "Freelancer", "Paid, without a single reminder. On to milestone two.", {
    length: 2.8,
  });
  await save();
}

async function dispute() {
  const { show, follow, save } = await film("dispute");
  // Prepared off camera: a job that is accepted and delivered.
  const client = await open("Client", "/jobs/new");
  await client.getByLabel("Title").fill("Translate a camera manual");
  await client.getByLabel("Category").selectOption("Writing");
  await client
    .getByLabel("Description")
    .fill("Translate 40 pages from German to English. Every page and every caption, in one document.");
  await button(client, "Continue").click();
  await client.getByLabel("Pay in").selectOption("usd");
  await client.getByLabel("What is delivered").fill("Complete translation");
  await client.getByLabel(/^Amount in/).fill("800");
  const later = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await client.getByLabel("Deadline").fill(later);
  await button(client, "Continue").click();
  await client.getByRole("radio", { name: /Invite someone I know/ }).check();
  await client.getByLabel("Freelancer's wallet address").fill(PERSONAS.freelancer);
  await button(client, "Continue").click();
  await button(client, "Fund with 800 mUSD").click();
  await client.getByRole("dialog").getByRole("button", { name: "Lock 800 mUSD" }).click();
  await done(client).getByRole("link", { name: "Open the job" }).click();
  await client.waitForURL(/\/jobs\/0x/);
  const url = new URL(client.url()).pathname;
  follow(url.split("/").pop());
  const freelancer = await open("Freelancer", url);
  await button(freelancer, "Accept job").click();
  await signQuietly(freelancer, "Accept job");
  await button(freelancer, "Deliver work").click();
  await freelancer.getByLabel("Link to your work").fill("https://example.com/manual-en");
  await button(freelancer, "Review delivery").click();
  await signQuietly(freelancer, "Deliver work");

  await button(client, "Open a dispute").click();
  await client.getByLabel("What is wrong with the work?").fill("Pages 21 to 40 are missing.");
  await show(client, "Client", "Half of the work is missing, so the client opens a dispute.", {
    at: button(client, "Review dispute"),
    press: true,
    length: 2.6,
  });
  await signQuietly(client, "Open dispute");
  await button(freelancer, "Add a statement").click();
  await freelancer
    .getByLabel("Your statement for the jurors")
    .fill("The source file I received ended at page 20.");
  await show(freelancer, "Freelancer", "Both sides tell the jurors what happened.", {
    at: button(freelancer, "Publish statement"),
    press: true,
    length: 2.6,
  });
  await signQuietly(freelancer, "Publish statement");

  await client.getByRole("link", { name: /Open dispute case/ }).click();
  await client.waitForURL(/\/jury\/\d+/);
  const casePath = new URL(client.url()).pathname;
  await show(client, "Client", "A random number picks three jurors who staked tokens.", {
    at: button(client, "Draw jurors"),
    press: true,
    length: 2.4,
  });
  await signQuietly(client, "Draw jurors");

  const { jurors } = await api(`/api/disputes/${casePath.split("/").pop()}`);
  const names = jurors.map(
    ({ juror }) =>
      `Juror ${PERSONAS.jurors.findIndex((address) => address.toLowerCase() === juror.toLowerCase()) + 1}`,
  );
  const pages = [];
  for (const [index, name] of names.entries()) {
    const page = await open(name, casePath);
    pages.push(page);
    await page
      .getByRole("radio", { name: index < 2 ? "No, refund the client" : "Yes, pay the freelancer" })
      .check();
    if (index === 0) {
      await show(page, name, "Every juror votes in secret, so nobody can copy.", {
        at: button(page, "Cast hidden vote"),
        press: true,
        length: 2.6,
      });
    } else await button(page, "Cast hidden vote").click();
    await signQuietly(page, "Cast hidden vote");
  }
  await client.getByText("Sealed vote is in").nth(2).waitFor();
  await show(client, "Client", "All votes are in, but still sealed.", {
    at: client.getByText("Sealed vote is in").nth(1),
    length: 2.2,
    ring: false,
  });
  for (const [index, page] of pages.entries()) {
    if (index === 1) {
      await show(page, names[1], "Then they reveal. Who stays silent loses the stake.", {
        at: button(page, "Reveal vote"),
        press: true,
        length: 2.4,
      });
    } else await button(page, "Reveal vote").click();
    await signQuietly(page, "Reveal vote");
  }
  await show(client, "Client", "Two of three agree. Anyone can close the case.", {
    at: button(client, "Close case and release money"),
    press: true,
    length: 2.4,
  });
  await signQuietly(client, "Close case");
  await client.getByRole("heading", { name: "The jurors sided with the client" }).waitFor();
  await show(client, "Client", "The contract pays by the result.", {
    at: client.getByRole("heading", { name: "The jurors sided with the client" }),
    length: 3,
    ring: false,
  });
  await save();
}

if (!only || only === "payment") await payment();
if (!only || only === "dispute") await dispute();
await browser.close();
// A browser that hangs while closing must not keep the script alive.
process.exit(0);
