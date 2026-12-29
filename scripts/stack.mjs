// Starts the whole project with one command: Anvil, contracts, demo jobs, indexer and web app.
//
//   node scripts/stack.mjs            development servers with demo jobs      (pnpm dev)
//   node scripts/stack.mjs --e2e      production build of the web app, own ports, no demo jobs
//   add --no-web to leave the web app out
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { foundryBinary, ROOT, runFoundry } from "./lib/foundry.mjs";
import { PERSONAS } from "./lib/personas.mjs";
import { seed } from "./seed.mjs";

const E2E = process.argv.includes("--e2e");
const PORTS = E2E
  ? { anvil: 18545, indexer: 42169, web: 3100 }
  : {
      anvil: Number(process.env.ANVIL_PORT) || 8545,
      indexer: Number(process.env.INDEXER_PORT) || 42069,
      web: Number(process.env.WEB_PORT) || 3000,
    };
const RPC_URL = `http://127.0.0.1:${PORTS.anvil}`;
const INDEXER_URL = `http://127.0.0.1:${PORTS.indexer}`;
const WEB_URL = `http://localhost:${PORTS.web}`;
// The end-to-end stack keeps its own deployment file and database, so it can run next to `pnpm dev`.
const DEPLOYMENTS = path.join(ROOT, E2E ? ".logs/e2e-deployments" : "deployments");
const DATABASE = path.join(ROOT, "indexer/.ponder", E2E ? "e2e" : "dev");

const children = [];
let stopping = false;

const MAX_ROOT = 120;

const color = (code, text) => (process.stdout.isTTY ? `\u001b[${code}m${text}\u001b[0m` : text);
const step = (text) => console.log(`${color(35, "trustlance")} ${text}`);

/** Starts a long-running process and prefixes its output. */
function start(name, command, args, { cwd = ROOT, env = {}, quiet = false } = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    // A process group of its own lets us stop grandchildren on macOS and Linux.
    detached: process.platform !== "win32",
  });
  child.recentOutput = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      child.recentOutput = (child.recentOutput + chunk).slice(-4000);
      if (quiet) return;
      for (const line of chunk.split(/\r?\n/)) if (line.trim()) console.log(`${color(36, name.padEnd(8))} ${line}`);
    });
  }
  child.on("error", (error) => fail(`${name} could not start: ${error.message}`));
  child.on("exit", (code) => {
    if (!stopping) fail(`${name} stopped unexpectedly (code ${code}).\n${child.recentOutput}`);
  });
  children.push(child);
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  const waits = children.map(
    (child) =>
      new Promise((resolve) => {
        if (child.exitCode !== null || child.pid === undefined) return resolve();
        child.once("exit", resolve);
        if (process.platform === "win32") {
          // /T also stops the workers that Next.js and Ponder start.
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        } else {
          try {
            process.kill(-child.pid, "SIGTERM");
          } catch {
            resolve();
          }
        }
      }),
  );
  const timeout = new Promise((resolve) => setTimeout(resolve, 5000));
  Promise.race([Promise.all(waits), timeout]).then(() => process.exit(code));
}

function fail(message) {
  if (stopping) return;
  console.error(`\n${color(31, "error")} ${message}`);
  stop(1);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
process.on("SIGHUP", () => stop(0));

function portIsFree(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => (socket.destroy(), resolve(false)));
    socket.once("error", () => resolve(true));
  });
}

async function waitFor(name, check, seconds = 120) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline && !stopping) {
    try {
      if (await check()) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!stopping) throw new Error(`${name} was not ready after ${seconds} seconds.`);
}

const rpc = async (method, params = []) => {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (await response.json()).result;
};

/** Path of a package's CLI script, so it can be started with `node` on every platform. */
function cli(workspace, pkg, file) {
  const { resolve } = createRequire(path.join(ROOT, workspace, "package.json"));
  // Searched by hand because Ponder does not export its package.json.
  const found = resolve
    .paths(pkg)
    .map((directory) => path.join(directory, pkg, file))
    .find(existsSync);
  if (!found) throw new Error(`${pkg} is not installed. Run "pnpm install" first.`);
  return found;
}

async function main() {
  // Node.js on Windows cannot read package files behind paths of 260 characters or more, and dependencies
  // need about 140 of them. Without this check the indexer fails with a confusing module error.
  if (process.platform === "win32" && ROOT.length > MAX_ROOT) {
    throw new Error(
      `This folder's path is ${ROOT.length} characters long. Windows needs ${MAX_ROOT} or fewer.\n` +
        `Move the project to a shorter path, for example C:\\dev\\trustlance, and run "pnpm install" again.`,
    );
  }
  for (const [name, port] of Object.entries(PORTS)) {
    if (!(await portIsFree(port))) {
      throw new Error(
        `Port ${port} (${name}) is already in use. Stop the other program, or set ${name.toUpperCase()}_PORT.`,
      );
    }
  }

  step("Starting Anvil");
  start("anvil", foundryBinary("anvil"), ["--port", String(PORTS.anvil)], { quiet: true });
  await waitFor("Anvil", async () => (await rpc("eth_chainId")) === "0x7a69", 30);

  step("Building and deploying the contracts");
  await mkdir(DEPLOYMENTS, { recursive: true });
  await runFoundry(
    "forge",
    [
      "script",
      "contracts/script/Deploy.s.sol:Deploy",
      "--rpc-url",
      RPC_URL,
      "--broadcast",
      // One transaction at a time. Sent together, Anvil can queue some of them forever.
      "--slow",
      "--unlocked",
      "--sender",
      PERSONAS.deployer,
    ],
    { env: { DEPLOYMENTS_DIR: path.relative(ROOT, DEPLOYMENTS).replaceAll("\\", "/") } },
  );
  const deployment = JSON.parse(await readFile(path.join(DEPLOYMENTS, "31337.json"), "utf8"));

  step(E2E ? "Staking the demo jurors" : "Creating demo jobs");
  await seed({ rpcUrl: RPC_URL, deployment, jobs: !E2E });

  // Ponder loads finalized blocks in one go and later ones step by step. Anvil finalizes a block after 64 more.
  const seededBlock = Number(await rpc("eth_blockNumber"));
  await rpc("anvil_mine", ["0x46"]);

  // Deploying and seeding used instant blocks. From here on time moves like on a real chain.
  await rpc("evm_setIntervalMining", [1]);

  step("Starting the indexer");
  // The chain is new, so an old index would describe jobs that no longer exist.
  await rm(DATABASE, { recursive: true, force: true });
  start(
    "indexer",
    process.execPath,
    [cli("indexer", "ponder", "dist/esm/bin/ponder.js"), "dev", "--port", String(PORTS.indexer), "--disable-ui", "--log-level", "warn"],
    {
      cwd: path.join(ROOT, "indexer"),
      env: {
        PONDER_CHAIN_ID: "31337",
        PONDER_RPC_URL_31337: RPC_URL,
        PONDER_DB_DIR: DATABASE,
        DEPLOYMENTS_DIR: DEPLOYMENTS,
        DATABASE_URL: "",
        PONDER_TELEMETRY_DISABLED: "true",
      },
    },
  );
  await waitFor("The indexer", async () => {
    const status = await (await fetch(`${INDEXER_URL}/status`)).json();
    return status.main.block.number >= seededBlock;
  });
  if (stopping) return;

  if (process.argv.includes("--no-web")) {
    step(`Ready without the web app. API: ${INDEXER_URL}/api/jobs`);
    return;
  }

  step("Starting the web app");
  start("web", process.execPath, [cli("web", "next", "dist/bin/next"), E2E ? "start" : "dev", "--port", String(PORTS.web)], {
    cwd: path.join(ROOT, "web"),
    env: {
      TRUSTLANCE_CHAIN_ID: "31337",
      TRUSTLANCE_RPC_URL: RPC_URL,
      TRUSTLANCE_INDEXER_URL: INDEXER_URL,
      DEPLOYMENTS_DIR: DEPLOYMENTS,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  await waitFor("The web app", async () => (await fetch(`${WEB_URL}/api/health`)).ok);
  if (stopping) return;

  console.log(`
  ${color(32, "TrustLance is running")}

    Web app   ${WEB_URL}
    API       ${INDEXER_URL}/api/jobs
    GraphQL   ${INDEXER_URL}/graphql
    Anvil     ${RPC_URL}  (chain 31337)

  Press "Connect wallet" and pick one of the demo wallets. No browser extension is needed.
  Everything runs on your computer with test money. Press Ctrl+C to stop.
`);
}

main().catch((error) => fail(error.message));
