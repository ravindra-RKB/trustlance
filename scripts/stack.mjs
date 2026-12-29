// Starts the whole project with one command: Anvil, contracts, demo jobs, indexer and web app.
//
//   node scripts/stack.mjs               development server with demo jobs      (pnpm dev)
//   node scripts/stack.mjs --production  the same with the production build     (pnpm preview)
//   node scripts/stack.mjs --e2e         production build, own ports, no demo jobs (pnpm test:e2e)
//   node scripts/stack.mjs --e2e --dev   the same with the development server   (pnpm test:e2e:dev)
//   add --no-web to leave the web app out
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { foundryBinary, ROOT, runFoundry } from "./lib/foundry.mjs";
import { PERSONAS } from "./lib/personas.mjs";
import { seed } from "./seed.mjs";

const E2E = process.argv.includes("--e2e");
const PRODUCTION = process.argv.includes("--production") || (E2E && !process.argv.includes("--dev"));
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
// The end-to-end stack keeps its own deployment file, so it can run next to `pnpm dev`.
const DEPLOYMENTS = path.join(ROOT, E2E ? ".logs/e2e-deployments" : "deployments");

const children = [];
let stopping = false;

const MAX_ROOT = 120;

const color = (code, text) => (process.stdout.isTTY ? `\u001b[${code}m${text}\u001b[0m` : text);
const step = (text) => console.log(`${color(35, "trustlance")} ${text}`);

/** Starts a long-running process and prefixes its output. `onExit` returns true when it handled the exit. */
function start(name, command, args, { cwd = ROOT, env = {}, quiet = false, onExit } = {}) {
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
      for (const line of chunk.split(/\r?\n/))
        if (line.trim()) console.log(`${color(36, name.padEnd(8))} ${line}`);
    });
  }
  child.on("error", (error) => fail(`${name} could not start: ${error.message}`));
  child.on("exit", (code) => {
    if (!stopping && !onExit?.(child))
      fail(`${name} stopped unexpectedly (code ${code}).\n${child.recentOutput}`);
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

/** Why a port cannot be used, or null when it can. */
async function portProblem(port) {
  // Someone answers. Checked first, because Windows lets two programs listen on the same port.
  const taken = await new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });
  if (taken) return "another program uses it";
  // Nobody answers, but the system can still refuse the port.
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", (error) => resolve(`the system refuses it (${error.code})`));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(null)));
  });
}

/** A port can stay blocked for a moment after a program that used it has stopped. */
async function freePort(port, seconds = 15) {
  const deadline = Date.now() + seconds * 1000;
  let problem = await portProblem(port);
  while (problem && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    problem = await portProblem(port);
  }
  return problem;
}

/**
 * Waits until a program answers. A crash is noticed at once by `start`, so the limit is only for a program that
 * hangs. It is generous, because a busy computer can need minutes for what normally takes seconds.
 */
async function waitFor(name, check, seconds = 300) {
  const started = Date.now();
  let nextNote = 30;
  while (Date.now() - started < seconds * 1000 && !stopping) {
    try {
      if (await check()) return;
    } catch {
      // Not up yet.
    }
    if (Date.now() - started > nextNote * 1000 && !stopping) {
      step(`Still waiting for ${name} (${nextNote} seconds)`);
      nextNote += 30;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!stopping)
    throw new Error(`Gave up on ${name} after ${seconds} seconds. It runs, but it does not answer.`);
}

/** An answer that never comes must not block the wait. */
const get = (url) => fetch(url, { signal: AbortSignal.timeout(10_000) });

const rpc = async (method, params = []) => {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return (await response.json()).result;
};

/** Windows now and then refuses a free port for a few seconds (os error 10013), so that start is repeated. */
async function startAnvil(attempt = 1) {
  const refused = await new Promise((resolve) => {
    let ready = false;
    start("anvil", foundryBinary("anvil"), ["--port", String(PORTS.anvil)], {
      quiet: true,
      onExit: ({ recentOutput }) => {
        if (ready || attempt === 5 || !/os error (10013|10048)/.test(recentOutput)) return false;
        resolve(true);
        return true;
      },
    });
    waitFor("Anvil", async () => (await rpc("eth_chainId")) === "0x7a69").then(
      () => {
        ready = true;
        resolve(false);
      },
      (error) => fail(error.message),
    );
  });
  if (!refused) return;
  step(`Port ${PORTS.anvil} was refused. Trying again (${attempt + 1} of 5)`);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await startAnvil(attempt + 1);
}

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
  if (PRODUCTION && !existsSync(path.join(ROOT, "web/.next/BUILD_ID"))) {
    throw new Error('This mode uses the production build. Run "pnpm build" first.');
  }
  const problems = await Promise.all(
    Object.entries(PORTS).map(async ([name, port]) => {
      const problem = await freePort(port);
      const hint = E2E ? "" : ` Set ${name.toUpperCase()}_PORT to use another one.`;
      return problem && `Port ${port} (${name}) is not free: ${problem}.${hint}`;
    }),
  );
  if (problems.some(Boolean)) throw new Error(problems.filter(Boolean).join("\n"));

  step("Starting Anvil");
  await startAnvil();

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

  const seededBlock = Number(await rpc("eth_blockNumber"));

  // Deploying and seeding used instant blocks. From here on time moves like on a real chain.
  await rpc("evm_setIntervalMining", [1]);

  step("Starting the indexer");
  start(
    "indexer",
    process.execPath,
    [
      cli("indexer", "ponder", "dist/esm/bin/ponder.js"),
      // Not "dev": its hot reload can close the in-memory database while a sync task still writes to it,
      // which ends the process. Restart after a change to the indexer.
      "start",
      "--schema",
      "trustlance",
      "--port",
      String(PORTS.indexer),
      "--hostname",
      "127.0.0.1",
      "--log-level",
      process.env.PONDER_LOG_LEVEL || "warn",
    ],
    {
      cwd: path.join(ROOT, "indexer"),
      env: {
        PONDER_CHAIN_ID: "31337",
        PONDER_RPC_URL_31337: RPC_URL,
        DEPLOYMENTS_DIR: DEPLOYMENTS,
        DATABASE_URL: "",
        PONDER_TELEMETRY_DISABLED: "true",
      },
    },
  );
  const indexerReady = waitFor("the indexer", async () => {
    const status = await (await get(`${INDEXER_URL}/status`)).json();
    return status.main.block.number >= seededBlock;
  });

  if (process.argv.includes("--no-web")) {
    await indexerReady;
    if (!stopping) step(`Ready without the web app. API: ${INDEXER_URL}/api/jobs`);
    return;
  }

  step("Starting the web app");
  start(
    "web",
    process.execPath,
    [
      cli("web", "next", "dist/bin/next"),
      PRODUCTION ? "start" : "dev",
      "--port",
      String(PORTS.web),
      "--hostname",
      "localhost",
    ],
    {
      cwd: path.join(ROOT, "web"),
      env: {
        TRUSTLANCE_CHAIN_ID: "31337",
        TRUSTLANCE_RPC_URL: RPC_URL,
        TRUSTLANCE_INDEXER_URL: INDEXER_URL,
        DEPLOYMENTS_DIR: DEPLOYMENTS,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  const webReady = waitFor("the web app", async () => (await get(`${WEB_URL}/api/health`)).ok);
  await Promise.all([indexerReady, webReady]);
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
