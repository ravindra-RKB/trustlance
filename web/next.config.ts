import path from "node:path";
import type { NextConfig } from "next";

const root = path.resolve(import.meta.dirname, "..");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Without these two, Next.js writes an AGENTS.md into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@trustlance/contracts", "@trustlance/indexer"],
  turbopack: { root },
  outputFileTracingRoot: root,
  // The deployment files are read at runtime, so hosting platforms have to ship them with the server.
  outputFileTracingIncludes: { "/*": ["../deployments/*.json"] },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default config;
