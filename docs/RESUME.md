# Resume lines

Every number comes from a run of this repository. The command that reproduces it is listed below.

- Built **TrustLance**, a freelance escrow platform on Ethereum (Solidity, Foundry, Next.js, TypeScript) that locks milestone payments in one contract per job and settles disputes through randomly drawn, staked jurors with commit-reveal voting.
- Tested the contracts with **114 unit, fuzz, invariant and attack tests** at **100% line and branch coverage**, covering reentrancy, ETH-rejecting receivers, fee-on-transfer tokens and vote copying; Slither reports **0 high-severity findings**.
- Automated **15 end-to-end browser tests** that check payouts against on-chain balances, including a full dispute with three jurors, and made the whole stack (chain, contracts, indexer, web app) start with **one command and no API keys**.

## Where the numbers come from

| Number                                                            | Command                                     |
| ----------------------------------------------------------------- | ------------------------------------------- |
| 114 tests                                                         | `pnpm test:contracts`                       |
| 100% of lines (556/556) and branches (143/143) in `contracts/src` | `pnpm coverage`                             |
| 0 high-severity findings                                          | `slither . --fail-high` with Slither 0.11.6 |
| 15 end-to-end tests                                               | `pnpm build && pnpm test:e2e`               |

Say that the contracts are unaudited and were never deployed to a public network. Mention only parts you can explain; [INTERVIEW.md](INTERVIEW.md) helps with that.
