// Deploys to Sepolia with an encrypted Foundry keystore. This script never sees a private key:
// Foundry asks for the keystore password in the terminal.
import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT, runFoundry } from "./lib/foundry.mjs";

const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const required = [
  "SEPOLIA_RPC_URL",
  "DEPLOYER_KEYSTORE_ACCOUNT",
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
  "--account",
  process.env.DEPLOYER_KEYSTORE_ACCOUNT,
  "--sender",
  process.env.DEPLOYER_ADDRESS,
  "--chain",
  "11155111",
];
if (process.argv.includes("--broadcast")) {
  args.push("--broadcast");
  if (process.env.ETHERSCAN_API_KEY)
    args.push("--verify", "--etherscan-api-key", process.env.ETHERSCAN_API_KEY);
} else {
  console.log("Simulation only. Add --broadcast to send the transactions.");
}

try {
  await runFoundry("forge", args, { inherit: true });
} catch {
  // Do not print the command line: it can contain an RPC URL with an API key in it.
  console.error("Deployment failed. See the Foundry output above.");
  process.exit(1);
}
console.log(`
Next steps:
  1. Add the "randomness" address from deployments/11155111.json as a consumer of your VRF subscription.
  2. Fund the subscription with test LINK.
`);
