// Finds the pinned Foundry binaries that pnpm installed, so nobody needs a global Foundry.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const require = createRequire(path.join(ROOT, "contracts/package.json"));
const ARCH = { x64: "amd64", arm64: "arm64" }[process.arch];

/** @param {"anvil" | "forge" | "cast"} tool */
export function foundryBinary(tool) {
  const pkg = `@foundry-rs/${tool}-${process.platform}-${ARCH}`;
  const file = process.platform === "win32" ? `${tool}.exe` : tool;
  try {
    return require.resolve(`${pkg}/bin/${file}`);
  } catch {
    throw new Error(`${pkg} is not installed. Run "pnpm install" first (supported: x64 and arm64).`);
  }
}

/** Runs a Foundry tool to completion. Output is captured, and only shown when something goes wrong. */
export function runFoundry(tool, args, { env = {}, inherit = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(foundryBinary(tool), args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout?.on("data", (chunk) => (output += chunk));
    child.stderr?.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve(output) : reject(new Error(`${tool} ${args[0]} failed (${code})\n${output}`)),
    );
  });
}
