"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import type { ReactNode } from "react";
import { LOCAL_CHAIN_ID } from "@/lib/config";
import { useAppConfig } from "./config-provider";
import { Button, Empty } from "./ui";

export function ConnectPrompt({
  title,
  demo,
  children,
}: {
  title: string;
  demo: string;
  children: ReactNode;
}) {
  const { openConnectModal } = useConnectModal();
  const { chainId } = useAppConfig();
  return (
    <Empty title={title} action={<Button onClick={openConnectModal}>Connect wallet</Button>}>
      <p>{children}</p>
      {chainId === LOCAL_CHAIN_ID && <p className="mt-2">On this local chain, try the wallet “{demo}”.</p>}
    </Empty>
  );
}
