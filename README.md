<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
  <img src="docs/brand/logo-light.svg" width="420" alt="TrustLance">
</picture>

### The money is there before the work starts.

A client locks the payment for a freelance job in a smart contract.<br>
Every approved milestone is paid at once. If the two disagree, a jury decides.

[![CI](https://github.com/ravindra-RKB/trustlance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ravindra-RKB/trustlance/actions/workflows/ci.yml)
[![Contract coverage: 100%](https://img.shields.io/badge/contract_coverage-100%25-1a6638)](#test-results)
[![Contract tests: 114](https://img.shields.io/badge/contract_tests-114-4a2fd0)](#test-results)
[![Status: unaudited, testnet only](https://img.shields.io/badge/status-unaudited%2C_testnet_only-b0241c)](docs/SECURITY.md)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/social-preview.png">
  <img src="docs/videos/idea.webp" width="900" alt="Film of 20 seconds: a client locks 1,200 in a contract, 300 is paid to the freelancer, 500 is disputed and three jurors send it back to the client, the last 400 is paid">
</picture>

**[Try it in two commands](#try-it-on-your-computer)** &nbsp;·&nbsp; **[See it in action](#see-it-in-action)** &nbsp;·&nbsp; **[How it is built](#how-it-is-built)** &nbsp;·&nbsp; **[Security](docs/SECURITY.md)**

</div>

## The idea

Freelancers fear working for free. Clients fear paying for nothing. Usually a platform sits in the middle, holds the money, takes a large cut and decides alone when there is a fight.

TrustLance replaces that middleman with a contract that both sides can read:

|                             | Without it                     | With TrustLance                                                                      |
| --------------------------- | ------------------------------ | ------------------------------------------------------------------------------------ |
| **Will I get paid?**        | You find out after the work    | The full amount is locked before you start, and anyone can check it                  |
| **The client is silent**    | You write reminders            | After the review period you claim the payment yourself                               |
| **The work never comes**    | You try to get your money back | After the deadline you take the refund yourself                                      |
| **You disagree**            | The platform decides           | Three randomly drawn jurors with their own stake vote in secret                      |
| **Who can touch the money** | The platform                   | Nobody but the rules of the contract. The owner can only stop _new_ jobs             |
| **Fee**                     | Whatever the platform asks     | 1% of what the freelancer earns, with a hard maximum of 5% in code. Refunds are free |

> [!WARNING]
> The contracts are **unaudited and for test networks only**. Never use them with real money. See [docs/SECURITY.md](docs/SECURITY.md).

## See it in action

Both films are recorded in the running app with real transactions on a local test chain. Pauses are cut. The amounts at the bottom are read from the index of the contract's events at every step. To pause or to share them, download the MP4 files: [payment](https://github.com/ravindra-RKB/trustlance/raw/HEAD/docs/videos/payment.mp4), [dispute](https://github.com/ravindra-RKB/trustlance/raw/HEAD/docs/videos/dispute.mp4), [the idea](https://github.com/ravindra-RKB/trustlance/raw/HEAD/docs/videos/idea.mp4).

### A job that goes well

The client describes the job, splits the budget and locks the money. The freelancer accepts, delivers and is paid.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/job.png">
  <img src="docs/videos/payment.webp" alt="Film of 30 seconds: a client creates and funds a job for 2 ETH, the freelancer accepts it and delivers, the client approves, and 0.792 ETH arrives in the freelancer's wallet">
</picture>

### A job that ends in a dispute

Half of the work is missing. Three jurors are drawn, vote in secret and reveal their votes. The contract pays by the result.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/case-dark.png">
  <img src="docs/videos/dispute.webp" alt="Film of 20 seconds: a client opens a dispute about 800 mUSD, both sides write a statement, three jurors vote in secret and reveal, and the money goes back to the client">
</picture>

## What it can do

**For clients**

- Post a job in four steps, from a template or from scratch. The budget is divided over the milestones for you, and the draft is saved in your browser.
- Pay in ETH or in a token. Choose from applicants or invite someone directly.
- Approve, dispute, give more time, or settle on any split both of you accept.

**For freelancers**

- See that the money is locked _before_ you start, and claim it yourself if the client goes silent.
- Prove what you delivered: the fingerprint of your file is stored on the chain.
- Put deadlines into your calendar, print a payment statement, and download all payments as a table.

**For jurors**

- Stake test tokens, get drawn at random, vote in secret, and earn the case fee when you vote with the majority.

**For everyone**

- A bell shows what is waiting for you, whichever role you have.
- Before every signature the app says in plain words what will happen and how much money moves.
- **[Proof of funds](docs/screenshots/proof.png):** a public page that asks the chain from your own browser whether every contract holds what it owes.
- A public reputation that nobody can edit, buy or transfer.
- Light and dark mode, phone screens, keyboard and screen reader support.

|                                                                                                                                        |                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Proof of funds page: all contracts hold at least what they owe](docs/screenshots/proof.png) **Proof of funds.** Do not trust, check. | ![Dialog that lists each amount before signing](docs/screenshots/sign.png) **Before every signature** the app says what happens and which amounts move. |
| ![Job page with milestone timeline](docs/screenshots/job.png) **Job page.** One notch per milestone, as wide as its share.             | ![Dispute case in dark mode](docs/screenshots/case-dark.png) **Dispute case** with sealed votes, in dark mode.                                          |
| ![Payment statement with amounts, fees and transactions](docs/screenshots/statement.png) **Payment statement** for printing.           | ![Client dashboard](docs/screenshots/dashboard.png) **Dashboard** sorted by whose turn it is.                                                           |
| ![List of jobs with search and filters](docs/screenshots/jobs.png) **Job list** with search and filters.                               | ![Public profile with ratings](docs/screenshots/profile.png) **Public profile** with ratings from finished jobs only.                                   |

<p align="center"><img src="docs/screenshots/phone-dark.png" width="280" alt="Job page on a phone in dark mode"></p>

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer and [pnpm](https://pnpm.io/installation) 9. Nothing else: no API keys, no browser extension, no crypto.

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts a local test chain, deploys the contracts, creates demo jobs, and runs the indexer and the web app. When it says **TrustLance is running**, open <http://localhost:3000>, press **Connect wallet** and pick a demo wallet such as **Demo: Client**. The demo wallets use Anvil's unlocked test accounts and contain no private key.

**Try a dispute:** connect as _Demo: Client_, open **Booking page for a climbing gym** and dispute the milestone in review. Open the case, press **Draw jurors**, and vote with the three juror wallets that were picked. Each wallet can be used in its own browser profile or by switching wallets.

<details>
<summary><b>Supported systems and help with common problems</b></summary>

- It is built for Windows (x64), macOS and Linux (x64 and arm64). So far it was run on Windows and, in CI, on Linux (x64).
- On Windows, keep the project in a folder with a short path such as `C:\dev\trustlance`, because Node.js cannot read package files behind paths of 260 characters or more.
- The first page you open takes longer, because Next.js compiles pages on demand. `pnpm build` followed by `pnpm preview` runs the same demo with the faster production build.
- If Windows reports `EACCES` or `os error 10013` for a port on `127.0.0.1`, something on the computer blocks the local connection for a moment, for example a security program. The start script tries again by itself.

</details>

## How it is built

```mermaid
flowchart TB
  W["Web app (Next.js) and wallet"]
  subgraph Chain["Smart contracts on Anvil or Sepolia"]
    F["EscrowFactory"]
    E["Escrow, one per job"]
    C["DisputeCourt"]
    R["Reputation"]
    V["Randomness: mock or Chainlink VRF"]
  end
  I["Indexer (Ponder)"]

  W -->|"signed transactions"| Chain
  F -->|"creates and funds"| E
  E -->|"dispute"| C
  C -->|"ruling"| E
  E -->|"finished job"| R
  C -->|"draws jurors"| V
  Chain -->|"events"| I
  I -->|"lists, search, history"| W
```

The indexer is only for lists, search and history. Before the app offers an action it reads the contract itself, so a slow indexer can never cause a wrong payment.

| Folder       | Content                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts/` | Solidity 0.8.30, Foundry, OpenZeppelin 5                                                                                               |
| `indexer/`   | Ponder 0.18 with a typed HTTP API and GraphQL                                                                                          |
| `web/`       | Next.js 16 (App Router), TypeScript strict, Tailwind 4, wagmi 2, viem, RainbowKit                                                      |
| `e2e/`       | Playwright tests against a fresh local chain and the production build                                                                  |
| `scripts/`   | Start script, demo data, deployment, coverage check, README films                                                                      |
| `docs/`      | [Decisions](docs/DECISIONS.md), [Security](docs/SECURITY.md), [Interview questions](docs/INTERVIEW.md), [Resume lines](docs/RESUME.md) |

## Contracts

| Contract                                                                                                                                   | What it does                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`EscrowFactory`](contracts/src/EscrowFactory.sol)                                                                                         | Creates and funds one escrow clone per job. Holds the fee for new jobs (hard maximum 5%), the token allowlist, and a pause that only stops new jobs.              |
| [`Escrow`](contracts/src/Escrow.sol)                                                                                                       | Holds the money of one job in ETH or an ERC-20 token. Handles delivery, approval, claims after silence, refunds after a missed deadline, settlements and rulings. |
| [`DisputeCourt`](contracts/src/DisputeCourt.sol)                                                                                           | Staked jurors, random selection, commit-reveal votes, rewards and slashing. Has no owner.                                                                         |
| [`Reputation`](contracts/src/Reputation.sol)                                                                                               | Permanent record of completed jobs and ratings from 1 to 5. Only the two parties of a completed job can rate, once each.                                          |
| [`MockRandomness`](contracts/src/randomness/MockRandomness.sol), [`ChainlinkVRFAdapter`](contracts/src/randomness/ChainlinkVRFAdapter.sol) | The two randomness providers: one for the local chain, one for Sepolia.                                                                                           |

### Life of a milestone

```mermaid
stateDiagram-v2
  [*] --> Funded: client funds the job
  Funded --> Submitted: freelancer delivers
  Funded --> Refunded: deadline missed or job cancelled
  Submitted --> Approved: client approves, or stays silent
  Submitted --> Disputed: client disputes during the review
  Disputed --> Resolved: jurors decide
  Funded --> Resolved: both agree on a split
  Submitted --> Resolved: both agree on a split
  Submitted --> Refunded: both agree to cancel
```

A tie, too few revealed votes or a failed draw always ends in a 50/50 split, so money can never get stuck in a dispute.

## Commands

| Command                                            | What it does                                                                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                         | Runs everything locally with demo jobs                                                                                                  |
| `pnpm build && pnpm preview`                       | The same with the production build                                                                                                      |
| `pnpm test:contracts`                              | Unit, fuzz, invariant and attack tests                                                                                                  |
| `pnpm coverage`                                    | Coverage of `contracts/src`; fails below 95% of lines                                                                                   |
| `pnpm build && pnpm test:e2e`                      | Browser tests on their own chain and ports. Windows uses the installed Edge; elsewhere run `pnpm exec playwright install chromium` once |
| `pnpm test:e2e:dev`                                | The two main flows against the development server                                                                                       |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Static checks                                                                                                                           |
| `pnpm abi`                                         | Regenerates the typed ABIs after a contract change                                                                                      |
| `pnpm screenshots`                                 | Takes the pictures above from the running app. The films are made with the scripts in [`scripts/videos`](scripts/videos)                |

## Test results

From real runs on 29 and 30 December 2026: on Windows 11 with Node.js 24.11.1, or on GitHub Actions where it says so. Nothing here is estimated.

| Check                                                  | Result                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract tests                                         | **114 passed, 0 failed**: 88 unit, 16 attack, 6 fuzz (512 runs each) and 4 invariant tests (4,096 calls each)                                                                                                                                                                                                                                |
| Contract tests, CI profile                             | **114 passed, 0 failed** with 2,000 runs per fuzz test and 24,576 calls per invariant                                                                                                                                                                                                                                                        |
| Coverage of `contracts/src`                            | **100%** of lines (556/556), statements (694/694), branches (143/143) and functions (82/82)                                                                                                                                                                                                                                                  |
| Slither 0.11.6                                         | **0 high**, 8 medium, 14 low, 11 informational; each one is [explained](docs/SECURITY.md#slither)                                                                                                                                                                                                                                            |
| Browser tests, production build                        | **15 passed, 0 failed** in 1.7 minutes on GitHub Actions, 30 December 2026: both main flows, refund, settlement, templates and drafts, the bell and the calendar, statement and payment table, proof of funds, form errors, contract errors, wrong network, a node that does not answer, accessibility in light and dark mode, phone screens |
| Browser tests, development server                      | **2 passed, 0 failed** in 4.9 minutes: both main flows (`pnpm test:e2e:dev`)                                                                                                                                                                                                                                                                 |
| Fresh clone                                            | `pnpm install --frozen-lockfile` and `pnpm dev` work; it was running after 92 seconds with all 7 demo jobs. Ctrl+C stopped every process within 2 seconds                                                                                                                                                                                    |
| GitHub Actions on Ubuntu                               | All four jobs passed: static checks, contract tests with coverage, Slither, and the build with both browser suites                                                                                                                                                                                                                           |
| Format, lint, type checks, ABI check, production build | pass                                                                                                                                                                                                                                                                                                                                         |

About two thirds of the random calls in the invariant tests are rejected by the contracts, as they should be: actors try things at the wrong time or without the right.

**Not verified:** a deployment to the real Sepolia network, Chainlink VRF with a real subscription, WalletConnect and Pinata with real keys, and macOS. The Sepolia script was tested against a local chain with Sepolia's chain ID.

## Deploying to Sepolia

Nothing in this repository has been deployed to a public network. To do it yourself:

1. Create an encrypted Foundry keystore. Foundry asks for the key and a password; neither ends up in a file of this project or in your shell history.

   ```bash
   pnpm exec cast wallet import trustlance-deployer --interactive
   ```

2. Create a [Chainlink VRF v2.5 subscription](https://vrf.chain.link) on Sepolia and fund it with test LINK.
3. Copy `.env.example` to `.env` and fill in the Sepolia section. It has no field for a private key.
4. Simulate first, then send. Only the second command signs, so only then does Foundry ask for the keystore password.

   ```bash
   pnpm deploy:sepolia
   pnpm deploy:sepolia --broadcast
   ```

5. Add the `randomness` address from `deployments/11155111.json` as a consumer of your VRF subscription. Without it, disputes end in a split after three days.
6. Start the indexer with `PONDER_CHAIN_ID=11155111`, and the web app with `TRUSTLANCE_CHAIN_ID=11155111` and the two URLs from `.env.example`.

## License

[MIT](LICENSE)
