"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { darkTheme, lightTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { WagmiProvider } from "wagmi";
import { NotFoundError } from "@/lib/api";
import { type AppConfig, LOCAL_CHAIN_ID } from "@/lib/config";
import { announceDemoWallets } from "@/lib/demo-wallets";
import { createWagmiConfig } from "@/lib/wagmi";
import { ConfigProvider } from "./config-provider";
import { useTheme } from "./theme";
import { TxProvider } from "./tx";

const walletTheme = {
  accentColor: "#c6f135",
  accentColorForeground: "#1b1430",
  borderRadius: "small",
  fontStack: "system",
} as const;

export function Providers({ config, children }: { config: AppConfig; children: ReactNode }) {
  const [wagmiConfig] = useState(() => {
    // Before wagmi starts, so that it finds the demo wallet again when a page is reloaded.
    if (config.chainId === LOCAL_CHAIN_ID) announceDemoWallets(config.rpcUrl, config.chainId);
    return createWagmiConfig(config);
  });
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5_000,
            retry: (count, error) => !(error instanceof NotFoundError) && count < 2,
          },
        },
      }),
  );
  const theme = useTheme();

  return (
    <ConfigProvider config={config}>
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          <RainbowKitProvider theme={theme === "dark" ? darkTheme(walletTheme) : lightTheme(walletTheme)}>
            <TxProvider>{children}</TxProvider>
          </RainbowKitProvider>
        </QueryClientProvider>
      </WagmiProvider>
    </ConfigProvider>
  );
}
