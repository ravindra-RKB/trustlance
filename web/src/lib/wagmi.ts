import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  coinbaseWallet,
  injectedWallet,
  metaMaskWallet,
  rainbowWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { type Chain, defineChain } from "viem";
import { sepolia } from "viem/chains";
import { createConfig, http } from "wagmi";
import { type AppConfig, LOCAL_CHAIN_ID } from "./config";

export function appChain(config: AppConfig): Chain {
  if (config.chainId === sepolia.id) return sepolia;
  return defineChain({
    id: config.chainId,
    name: config.chainId === LOCAL_CHAIN_ID ? "Local test chain" : `Chain ${config.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
    testnet: true,
  });
}

export function createWagmiConfig(config: AppConfig) {
  const chain = appChain(config);
  const projectId = config.walletConnectProjectId;
  const connectors = connectorsForWallets(
    [
      {
        groupName: "Wallets",
        // Browser wallets need no key. The others go through WalletConnect, so they appear only with a key.
        wallets: projectId
          ? [injectedWallet, metaMaskWallet, coinbaseWallet, rainbowWallet, walletConnectWallet]
          : [injectedWallet],
      },
    ],
    { appName: "TrustLance", projectId: projectId ?? "not-configured" },
  );
  return createConfig({
    chains: [chain],
    connectors,
    transports: { [chain.id]: http(config.rpcUrl) },
    pollingInterval: config.chainId === LOCAL_CHAIN_ID ? 700 : 4_000,
    ssr: true,
  });
}
