import {
  disputeCourtAbi,
  escrowAbi,
  escrowFactoryAbi,
  reputationAbi,
} from "@trustlance/contracts/abi";
import { createConfig, factory } from "ponder";
import { getAbiItem } from "viem";
import { loadDeployment } from "./src/deployment";

const chainId = Number(process.env.PONDER_CHAIN_ID ?? 31337);
const isLocal = chainId === 31337;
const deployment = loadDeployment(chainId);
const rpc = process.env[`PONDER_RPC_URL_${chainId}`] || (isLocal ? "http://127.0.0.1:8545" : "");
if (!rpc) throw new Error(`Set PONDER_RPC_URL_${chainId} to an RPC endpoint for chain ${chainId}.`);

const { startBlock } = deployment;

export default createConfig({
  database: process.env.DATABASE_URL
    ? { kind: "postgres", connectionString: process.env.DATABASE_URL }
    : { kind: "pglite", directory: process.env.PONDER_DB_DIR || ".ponder/pglite" },
  chains: {
    main: {
      id: chainId,
      rpc,
      pollingInterval: isLocal ? 500 : 4000,
      // Anvil starts from zero on every run, so cached responses would be wrong.
      ...(isLocal ? { cacheRpcRequests: false } : {}),
    },
  },
  contracts: {
    EscrowFactory: { abi: escrowFactoryAbi, chain: "main", address: deployment.factory, startBlock },
    Escrow: {
      abi: escrowAbi,
      chain: "main",
      address: factory({
        address: deployment.factory,
        event: getAbiItem({ abi: escrowFactoryAbi, name: "JobCreated" }),
        parameter: "escrow",
      }),
      startBlock,
    },
    DisputeCourt: { abi: disputeCourtAbi, chain: "main", address: deployment.court, startBlock },
    Reputation: { abi: reputationAbi, chain: "main", address: deployment.reputation, startBlock },
  },
});
