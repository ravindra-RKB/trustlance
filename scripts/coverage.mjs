// Runs Foundry coverage and fails when line coverage of contracts/src is below the limit.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ROOT, runFoundry } from "./lib/foundry.mjs";

const MINIMUM = 95;
const report = path.join(ROOT, "contracts/lcov.info");

await runFoundry(
  "forge",
  [
    "coverage",
    "--report=summary",
    "--report=lcov",
    `--report-file=${report}`,
    "--no-match-coverage=(test|script)/",
    // Fuzz and invariant runs are slow without the optimizer and are run by `forge test` anyway.
    "--no-match-path=contracts/test/{fuzz,invariant}/*",
  ],
  { inherit: true },
);

let found = 0;
let hit = 0;
for (const line of (await readFile(report, "utf8")).split("\n")) {
  if (line.startsWith("LF:")) found += Number(line.slice(3));
  if (line.startsWith("LH:")) hit += Number(line.slice(3));
}
const percent = (100 * hit) / found;
console.log(`Line coverage of contracts/src: ${percent.toFixed(2)}% (${hit}/${found}), minimum ${MINIMUM}%`);
if (percent < MINIMUM) process.exit(1);
