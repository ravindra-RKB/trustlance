import type { Address } from "viem";

/** Settings read on the server for every request and handed to the browser. Contains nothing secret. */
export type AppConfig = {
  chainId: number;
  rpcUrl: string;
  indexerUrl: string;
  contracts: {
    factory: Address;
    court: Address;
    reputation: Address;
    randomness: Address;
    stakeToken: Address;
    stablecoin: Address;
  };
  randomnessKind: "mock" | "chainlink-vrf";
  walletConnectProjectId: string | null;
  ipfsUpload: boolean;
};

export const LOCAL_CHAIN_ID = 31337;
