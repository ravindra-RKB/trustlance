import { readFileSync } from "node:fs";
import path from "node:path";
import type { Address } from "viem";

export type Deployment = {
  chainId: number;
  startBlock: number;
  factory: Address;
  court: Address;
  reputation: Address;
};

/** Reads the addresses written by contracts/script/Deploy.s.sol. */
export function loadDeployment(chainId: number): Deployment {
  const directory = process.env.DEPLOYMENTS_DIR || path.resolve(process.cwd(), "../deployments");
  const file = path.join(directory, `${chainId}.json`);
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Deployment;
  } catch {
    throw new Error(`No deployment found at ${file}. Deploy the contracts first (locally: pnpm dev).`);
  }
}
