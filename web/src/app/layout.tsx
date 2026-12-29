import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { NetworkBanner, SiteFooter, SiteHeader } from "@/components/site-shell";
import { themeScript } from "@/components/theme";
import { loadConfig } from "@/lib/config.server";

export const metadata: Metadata = {
  title: {
    default: "TrustLance: freelance work with the money locked up front",
    template: "%s | TrustLance",
  },
  description:
    "Clients lock the payment in a smart contract, freelancers get paid milestone by milestone, and staked jurors settle disputes. Unaudited, for test networks only.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#120d1d" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Settings are read per request, so the same build runs against any deployment.
  await connection();
  const config = await loadConfig();
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-dvh flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a
          href="#main"
          className="sr-only rounded-md bg-accent px-4 py-3 font-semibold text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
        >
          Skip to content
        </a>
        <Providers config={config}>
          <SiteHeader />
          <NetworkBanner />
          <main
            id="main"
            tabIndex={-1}
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 outline-none sm:px-6 sm:py-14"
          >
            {children}
          </main>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
