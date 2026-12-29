// Deploys to Sepolia with an encrypted Foundry keystore. This script never sees a private key:
// Foundry asks for the keystore password in the terminal.
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { ROOT, runFoundry } from "./lib/foundry.mjs";

const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
// `OWNER_ADDRESS=` means "use the default". Foundry would try to read the empty text as an address.
for (const [name, value] of Object.entries(process.env)) if (value === "") delete process.env[name];

const broadcast = process.argv.includes("--broadcast");
// Foundry writes the addresses before anything is sent, so they go to a draft first. The apps read the final
// file, which must never contain contracts that do not exist.
const draft = ".logs/sepolia-draft";

const required = [
  "SEPOLIA_RPC_URL",
  ...(broadcast ? ["DEPLOYER_KEYSTORE_ACCOUNT"] : []),
  "DEPLOYER_ADDRESS",
  "VRF_COORDINATOR",
  "VRF_KEY_HASH",
  "VRF_SUBSCRIPTION_ID",
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(", ")}. See .env.example.`);
  process.exit(1);
}

const args = [
  "script",
  "contracts/script/Deploy.s.sol:Deploy",
  "--rpc-url",
  process.env.SEPOLIA_RPC_URL,
  "--sender",
  process.env.DEPLOYER_ADDRESS,
  "--chain",
  "11155111",
];
if (broadcast) {
  // One by one, so a transaction is only sent when the contract it calls exists.
  args.push("--account", process.env.DEPLOYER_KEYSTORE_ACCOUNT, "--broadcast", "--slow");
  if (process.env.ETHERSCAN_API_KEY)
    args.push("--verify", "--etherscan-api-key", process.env.ETHERSCAN_API_KEY);
} else {
  console.log("Simulation only. Add --broadcast to send the transactions.");
}

try {
  await mkdir(path.join(ROOT, draft), { recursive: true });
  await runFoundry("forge", args, { inherit: true, env: { DEPLOYMENTS_DIR: draft } });
} catch {
  // Do not print the command line: it can contain an RPC URL with an API key in it.
  console.error("Deployment failed. See the Foundry output above.");
  process.exit(1);
}

if (broadcast) {
  await copyFile(path.join(ROOT, draft, "11155111.json"), path.join(ROOT, "deployments/11155111.json"));
  console.log(`
Deployed. The addresses are in deployments/11155111.json.
Next steps:
  1. Add the "randomness" address from that file as a consumer of your VRF subscription.
  2. Fund the subscription with test LINK.
`);
} else {
  console.log("The simulation worked. Nothing was sent.");
}
