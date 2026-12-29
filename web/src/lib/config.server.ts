import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { type AppConfig, LOCAL_CHAIN_ID } from "./config";

/** Reads settings at request time, so one build works for every deployment. */
export async function loadConfig(): Promise<AppConfig> {
  const chainId = Number(process.env.TRUSTLANCE_CHAIN_ID ?? LOCAL_CHAIN_ID);
  const local = chainId === LOCAL_CHAIN_ID;
  const directory = process.env.DEPLOYMENTS_DIR || path.join(process.cwd(), "..", "deployments");
  const file = path.join(/* turbopackIgnore: true */ directory, `${chainId}.json`);

  let deployment;
  try {
    deployment = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Error(`No contracts found for chain ${chainId}. Run "pnpm dev", or deploy them first.`);
  }

  const rpcUrl = process.env.TRUSTLANCE_RPC_URL || (local ? "http://127.0.0.1:8545" : "");
  if (!rpcUrl) throw new Error("Set TRUSTLANCE_RPC_URL to a public RPC endpoint.");

  return {
    chainId,
    rpcUrl,
    indexerUrl: process.env.TRUSTLANCE_INDEXER_URL || "http://127.0.0.1:42069",
    contracts: {
      factory: deployment.factory,
      court: deployment.court,
      reputation: deployment.reputation,
      randomness: deployment.randomness,
      stakeToken: deployment.stakeToken,
      stablecoin: deployment.stablecoin,
    },
    randomnessKind: deployment.randomnessKind,
    walletConnectProjectId: process.env.WALLETCONNECT_PROJECT_ID || null,
    ipfsUpload: Boolean(process.env.PINATA_JWT),
  };
}
