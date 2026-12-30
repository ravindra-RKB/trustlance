"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import { LOCAL_CHAIN_ID } from "@/lib/config";
import { demoLabel } from "@/lib/demo-wallets";
import { readableError } from "@/lib/errors";
import { shortAddress } from "@/lib/format";
import { useAppConfig } from "./config-provider";
import { InboxButton } from "./inbox";
import { LogoMark } from "./logo";
import { ThemeToggle } from "./theme";
import { Button } from "./ui";

const LINKS = [
  { href: "/jobs", label: "Find work", exact: true },
  { href: "/jobs/new", label: "Post a job" },
  { href: "/dashboard/client", label: "My jobs" },
  { href: "/dashboard/freelancer", label: "My work" },
  { href: "/jury", label: "Jury" },
];

function Logo({ compact }: { compact: boolean }) {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded font-display text-xl font-extrabold tracking-tight"
    >
      <LogoMark className="h-6 w-auto shrink-0" />
      {/* With a wallet connected, small phones have no room for the name next to the buttons. */}
      <span className={compact ? "max-[26rem]:sr-only" : ""}>TrustLance</span>
    </Link>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  // Remembering the path the menu was opened on closes it by itself after a navigation.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const { isConnected } = useAccount();

  const links = LINKS.map(({ href, label, exact }) => {
    const active = exact ? pathname === href : pathname.startsWith(href);
    return (
      <li key={href}>
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className={`flex min-h-11 items-center rounded px-2.5 font-medium whitespace-nowrap hover:underline hover:underline-offset-8 ${
            active ? "underline decoration-accent-strong decoration-4 underline-offset-8" : ""
          }`}
        >
          {label}
        </Link>
      </li>
    );
  });

  return (
    <header className="sticky top-0 z-30 border-b bg-canvas print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 px-4 py-2 sm:gap-x-4 sm:px-6">
        <Logo compact={isConnected} />
        <nav aria-label="Main" className="ml-4 hidden lg:block">
          <ul className="flex">{links}</ul>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <span className="hidden lg:block">
            <ThemeToggle />
          </span>
          <InboxButton />
          <WalletButton />
          <button
            type="button"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpenOn(open ? null : pathname)}
            className="grid size-11 place-items-center rounded-md hover:bg-sunken lg:hidden"
          >
            <span className="sr-only">Menu</span>
            <svg
              viewBox="0 0 20 20"
              className="size-5"
              aria-hidden="true"
              stroke="currentColor"
              strokeWidth="2"
            >
              {open ? <path d="m4 4 12 12M16 4 4 16" /> : <path d="M2 5h16M2 10h16M2 15h16" />}
            </svg>
          </button>
        </div>
        <nav id="mobile-menu" aria-label="Main" hidden={!open} className="w-full pb-2 lg:hidden">
          <ul>{links}</ul>
          <ThemeToggle labelled />
        </nav>
      </div>
    </header>
  );
}

function WalletButton() {
  const { chainId } = useAppConfig();
  return (
    <ConnectButton.Custom>
      {({ account, chain, mounted, openAccountModal, openChainModal, openConnectModal }) => {
        // The server does not know the wallet, so nothing is shown until the browser does.
        if (!mounted) return <div aria-hidden="true" className="h-11 w-36" />;
        if (!account || !chain) {
          return (
            <Button onClick={openConnectModal} className="px-4 whitespace-nowrap">
              Connect<span className="hidden sm:inline">&nbsp;wallet</span>
            </Button>
          );
        }
        if (chain.unsupported) {
          return (
            <Button variant="danger" onClick={openChainModal}>
              Wrong network
            </Button>
          );
        }
        const label = chainId === LOCAL_CHAIN_ID ? demoLabel(account.address) : null;
        return (
          <Button variant="secondary" onClick={openAccountModal} className="gap-2 px-3 sm:px-4">
            {label && <span>{label}</span>}
            <span className={`font-mono text-xs sm:text-sm ${label ? "hidden sm:inline" : ""}`}>
              {shortAddress(account.address)}
            </span>
          </Button>
        );
      }}
    </ConnectButton.Custom>
  );
}

export function NetworkBanner() {
  const { chainId } = useAppConfig();
  const account = useAccount();
  const { chains, switchChain, isPending, error } = useSwitchChain();
  if (!account.isConnected || account.chainId === chainId) return null;
  const name = chains.find((chain) => chain.id === chainId)?.name;
  return (
    <div role="alert" className="border-b border-submitted bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
        <p className="flex-1">
          <strong>Your wallet is on another network.</strong> TrustLance runs on {name}. You can look around,
          but you have to switch before you can sign anything.
          {error && <span className="block text-disputed">{readableError(error)}</span>}
        </p>
        <Button disabled={isPending} onClick={() => switchChain({ chainId })}>
          {isPending ? "Switching…" : `Switch to ${name}`}
        </Button>
      </div>
    </div>
  );
}

export function SiteFooter() {
  const { chainId } = useAppConfig();
  return (
    <footer className="border-t print:hidden">
      <div className="mx-auto max-w-6xl space-y-1 px-4 py-8 text-sm text-muted sm:px-6">
        <p>
          <strong className="text-ink">Test networks only.</strong> The contracts are unaudited. Never send
          real money to them.
        </p>
        <p>
          {chainId === LOCAL_CHAIN_ID
            ? "You are on a local test chain on this computer. Jobs marked “Demo” come from the start script."
            : `Connected to test network ${chainId}.`}
        </p>
        <p className="pt-2">
          <Link href="/proof" className="prose-link inline-flex min-h-6 items-center">
            Proof of funds: check every contract yourself
          </Link>
        </p>
      </div>
    </footer>
  );
}
