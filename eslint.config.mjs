import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "**/.next/**",
    "**/next-env.d.ts",
    ".logs/**",
    "contracts/{abi,out,cache,broadcast}/**",
    "indexer/{.ponder,generated}/**",
    "indexer/ponder-env.d.ts",
  ]),
  ...nextVitals,
  ...nextTypescript,
  {
    settings: { next: { rootDir: "web" } },
    rules: {
      eqeqeq: "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // The app uses the App Router only.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  { files: ["scripts/**"], rules: { "no-console": "off" } },
]);
