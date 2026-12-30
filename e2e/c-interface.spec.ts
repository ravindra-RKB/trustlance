import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { createJob, ethBalance, openAs, signAndClose, WALLETS } from "./helpers";

test("cancel an open job and get the full amount back", async ({ browser }) => {
  const client = await openAs(browser, "Client");
  await createJob(client, {
    title: "Job that is cancelled",
    description: "This job is cancelled before anyone accepts it, to test the refund.",
    milestones: [{ title: "Everything", amount: "1", days: 5 }],
    total: "1 ETH",
  });
  await client.getByRole("button", { name: "Cancel job and get refund" }).click();
  await signAndClose(client, {
    title: "Cancel this job",
    moves: ["1 ETH"],
    confirm: "Cancel job",
    success: "The job is cancelled.",
  });
  await expect(client.getByText("Cancelled", { exact: true })).toBeVisible();
  await client.goto("/dashboard/client");
  const before = await ethBalance(WALLETS.Client!);
  await client.getByRole("button", { name: "Withdraw from Job that is cancelled" }).click();
  await signAndClose(client, {
    title: "Withdraw your money",
    moves: ["1 ETH"],
    confirm: "Withdraw 1 ETH",
    success: "confirmed",
  });
  expect((await ethBalance(WALLETS.Client!)) - before).toBeGreaterThan(999n * 10n ** 15n);
  await client.context().close();
});

test("both sides agree on a split", async ({ browser }) => {
  const client = await openAs(browser, "Client");
  const path = await createJob(client, {
    title: "Job that ends early",
    description: "Both sides agree to stop halfway and split the money between them.",
    milestones: [{ title: "Everything", amount: "2", days: 5 }],
    invite: WALLETS.Freelancer,
    total: "2 ETH",
  });
  const freelancer = await openAs(browser, "Freelancer", path);
  await freelancer.getByRole("button", { name: "Accept job" }).click();
  await signAndClose(freelancer, {
    title: "Accept this job",
    moves: [],
    confirm: "Accept job",
    success: "The job is yours.",
  });
  await freelancer.getByRole("button", { name: "Make an offer" }).click();
  await freelancer.getByRole("slider").fill("25");
  await freelancer.getByRole("button", { name: "Offer 25%" }).click();
  await signAndClose(freelancer, {
    title: "Offer a split",
    moves: [],
    confirm: "Send offer",
    success: "Your offer is out.",
  });
  await client.getByRole("button", { name: "Accept offer" }).click();
  await signAndClose(client, {
    title: "Agree to the split",
    moves: ["0.495 ETH", "1.5 ETH", "0.005 ETH"],
    confirm: "Accept offer",
    success: "settled as agreed",
  });
  await expect(client.getByText("1 milestone: 1 resolved")).toBeVisible();
  await client.context().close();
  await freelancer.context().close();
});

test("the wizard explains mistakes and moves the focus to them", async ({ page }) => {
  await page.goto("/jobs/new");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Title")).toBeFocused();
  await expect(page.getByText("Write a title with at least 5 characters.")).toBeVisible();
  await page.getByLabel("Title").fill("Valid title");
  await page.getByLabel("Category").selectOption("Writing");
  await page.getByLabel("Description").fill("A description that is long enough.");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("What is delivered").fill("Text");
  await page.getByLabel("Amount in ETH").fill("-1");
  await page.getByLabel("Deadline").fill("2020-01-01");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Enter an amount above zero")).toBeVisible();
  await expect(page.getByText("The deadline must be in the future.")).toBeVisible();
});

test("a contract error is shown as a readable sentence", async ({ browser }) => {
  const juror = await openAs(browser, "Juror 1", "/jury");
  // The wallet answers every simulation with the error the court gives while jurors are being drawn.
  const drawPending = "0x" + (await selector("DrawPending()"));
  await juror.route("http://127.0.0.1:18545/**", async (route) => {
    const body = route.request().postDataJSON() as {
      id: number;
      method: string;
      params: { data?: string }[];
    };
    if (body.method === "eth_call" && body.params[0]?.data?.startsWith("0x2e17de78")) {
      return route.fulfill({
        json: {
          jsonrpc: "2.0",
          id: body.id,
          error: { code: 3, message: "execution reverted", data: drawPending },
        },
      });
    }
    return route.continue();
  });
  await juror.getByLabel("Take back TLJ").fill("200");
  await juror.getByRole("button", { name: "Take back", exact: true }).click();
  const dialog = juror.getByRole("dialog", { name: "Take back your stake" });
  await dialog.getByRole("button", { name: "Take back 200 TLJ" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Jurors are being drawn right now.");
  await expect(dialog.getByRole("button", { name: "Try again" })).toBeEnabled();
  await juror.context().close();
});

async function selector(signature: string) {
  const { keccak256, stringToHex } = await import("viem");
  return keccak256(stringToHex(signature)).slice(2, 10);
}

test("a reload keeps the wallet connected while the node does not answer", async ({ browser }) => {
  const client = await openAs(browser, "Client", "/jobs");
  let blocked = 0;
  await client.route("http://127.0.0.1:18545/**", (route) => {
    blocked++;
    return route.abort("accessdenied");
  });
  await client.reload();
  await expect(client.getByRole("banner").getByRole("button", { name: "Client" })).toBeVisible();

  // The balance on the jury page is still read from the node, so requests really were blocked.
  await client.goto("/jury");
  await expect(client.getByRole("banner").getByRole("button", { name: "Client" })).toBeVisible();
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await client.context().close();
});

test("a wallet on another network gets a prompt to switch", async ({ page }) => {
  await page.addInitScript((address) => {
    let chainId = "0x1";
    let allowed = false;
    const listeners: Record<string, ((value: unknown) => void)[]> = {};
    const provider = {
      on: (event: string, listener: (value: unknown) => void) => (listeners[event] ??= []).push(listener),
      removeListener: () => {},
      request: async ({ method, params }: { method: string; params?: { chainId: string }[] }) => {
        if (method === "eth_chainId") return chainId;
        // Like a real wallet: no account is visible before the user allows it.
        if (method === "eth_accounts") return allowed ? [address] : [];
        if (method === "eth_requestAccounts" || method === "wallet_requestPermissions") {
          allowed = true;
          return method === "eth_requestAccounts"
            ? [address]
            : [{ parentCapability: "eth_accounts", caveats: [] }];
        }
        if (method === "wallet_switchEthereumChain") {
          chainId = params![0]!.chainId;
          listeners.chainChanged?.forEach((listener) => listener(chainId));
          return null;
        }
        throw Object.assign(new Error(`${method} is not supported`), { code: 4200 });
      },
    };
    // Lets the test change the network from the wallet's side, as a user can at any time.
    Object.assign(window, {
      changeWalletNetwork: (id: string) => {
        chainId = id;
        listeners.chainChanged?.forEach((listener) => listener(id));
      },
    });
    const detail = {
      info: {
        uuid: "0b7a4c2e-0000-4000-8000-000000000001",
        name: "Mainnet wallet",
        rdns: "test.mainnet",
        icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      },
      provider,
    };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, WALLETS.Client!);
  await page.goto("/jury");
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Mainnet wallet" }).click();
  // Connecting already moves the wallet to the right network.
  await expect(page.getByRole("banner").getByRole("button", { name: "Client" })).toBeVisible();
  await expect(page.getByText("Your wallet is on another network.")).toBeHidden();
  await page.evaluate(() =>
    (window as unknown as { changeWalletNetwork: (id: string) => void }).changeWalletNetwork("0x1"),
  );
  await expect(page.getByText("Your wallet is on another network.")).toBeVisible();
  await page.getByRole("button", { name: "Switch to Local test chain" }).click();
  await expect(page.getByText("Your wallet is on another network.")).toBeHidden();
});

const PAGES = [
  "/",
  "/jobs",
  "/jobs/new",
  "/dashboard/client",
  "/dashboard/freelancer",
  "/jury",
  "/proof",
  `/profile/${WALLETS.Freelancer}`,
];

const settle = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[role=status] .animate-pulse")).toHaveCount(0);
};

for (const theme of ["light", "dark"] as const) {
  test(`no accessibility violations in ${theme} mode`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: theme });
    const page = await context.newPage();
    const { items } = (await (await fetch("http://127.0.0.1:42169/api/jobs?limit=1")).json()) as {
      items: { id: string }[];
    };
    const { items: cases } = (await (await fetch("http://127.0.0.1:42169/api/disputes")).json()) as {
      items: { id: number }[];
    };
    expect(cases.length, "test (b) opens the dispute whose page is checked here").toBeGreaterThan(0);
    const finished = (await (
      await fetch("http://127.0.0.1:42169/api/jobs?status=completed&limit=1")
    ).json()) as { items: { id: string }[] };
    expect(finished.items.length, "test (a) finishes a job whose statement is checked here").toBe(1);
    for (const path of [
      ...PAGES,
      `/jobs/${items[0]!.id}`,
      `/jobs/${finished.items[0]!.id}/receipt`,
      `/jury/${cases[0]!.id}`,
    ]) {
      await page.goto(path);
      await settle(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        violations.map(
          ({ id, nodes }) => `${path} ${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
        ),
      ).toEqual([]);
    }
    await context.close();
  });
}

test("every page fits a phone screen, and the menu works with the keyboard", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  for (const path of PAGES) {
    await page.goto(path);
    await settle(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/jobs");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await context.close();
});
