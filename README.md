# TrustLance

**Freelance work with the money locked up front.** A client locks the payment in a smart contract, split into milestones. The freelancer delivers, the client approves, and the money is released. If they disagree, three staked jurors vote in secret and the contract pays by the result.

> [!WARNING]
> The contracts are **unaudited and for test networks only**. Never use them with real money. See [docs/SECURITY.md](docs/SECURITY.md).

![Landing page with an example job in three milestones, one of them in dispute](docs/screenshots/landing.png)

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer and [pnpm](https://pnpm.io/installation) 9. Nothing else: no API keys, no browser extension, no global Foundry.

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts a local Anvil chain, deploys the contracts, creates demo jobs, and runs the indexer and the web app. When it says **TrustLance is running**, open <http://localhost:3000>, press **Connect wallet** and pick a demo wallet such as **Demo: Client**. The demo wallets use Anvil's unlocked test accounts and contain no private key.

It is built for Windows (x64), macOS and Linux (x64 and arm64); so far it was run on Windows and, in CI, on Linux (x64). On Windows, keep the project in a folder with a short path such as `C:\dev\trustlance`, because Node.js cannot read package files behind paths of 260 characters or more. The first page you open takes longer, because Next.js compiles pages on demand. `pnpm build` followed by `pnpm preview` runs the same demo with the faster production build.

If Windows reports `EACCES` or `os error 10013` for a port on `127.0.0.1`, something on the computer blocks the local connection for a moment, for example a security program. The start script tries again by itself.

**Try a dispute:** connect as _Demo: Client_, open **Booking page for a climbing gym** and dispute the milestone in review. Open the case, press **Draw jurors**, and vote with the three juror wallets that were picked. Each wallet can be used in its own browser profile or by switching wallets.

## What it looks like

|                                                                                                                                                                     |                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Job page with milestone timeline](docs/screenshots/job.png) **Job page.** The bar is a tally stick: one notch per milestone, as wide as its share of the payment. | ![Dialog that lists each amount before signing](docs/screenshots/sign.png) **Before every signature** the app says what happens and which amounts move. |
| ![Dispute case in dark mode](docs/screenshots/case-dark.png) **Dispute case** with sealed votes, in dark mode.                                                      | ![List of jobs with search and filters](docs/screenshots/jobs.png) **Job list** with search and filters.                                                |
| ![Client dashboard](docs/screenshots/dashboard.png) **Dashboard** sorted by whose turn it is.                                                                       | ![Public profile with ratings](docs/screenshots/profile.png) **Public profile** with ratings that nobody can edit.                                      |

<p align="center"><img src="docs/screenshots/phone-dark.png" width="280" alt="Job page on a phone in dark mode"></p>

The screenshots come from the running app with its demo data (`pnpm screenshots`).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W[Next.js web app]
    K[Wallet]
  end
  subgraph Chain[Anvil or Sepolia]
    F[EscrowFactory]
    E1[Escrow clone per job]
    C[DisputeCourt]
    R[Reputation]
    V[Randomness: mock or Chainlink VRF]
  end
  I[Ponder indexer with typed API]

  W -- "simulate, then ask to sign" --> K
  K -- transactions --> F & E1 & C & R
  F -- creates and funds --> E1
  E1 -- opens disputes --> C
  C -- requests a random number --> V
  C -- delivers the ruling --> E1
  E1 -- records completion --> R
  F & E1 & C & R -- events --> I
  I -- "lists, search, history" --> W
  E1 & C -- "live state before each action" --> W
```

The indexer is only for lists, search and history. Before the app offers an action it reads the contract itself, so a slow indexer can never cause a wrong payment.

| Folder       | Content                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts/` | Solidity 0.8.30, Foundry, OpenZeppelin 5                                                                                               |
| `indexer/`   | Ponder 0.18 with a typed HTTP API and GraphQL                                                                                          |
| `web/`       | Next.js 16 (App Router), TypeScript strict, Tailwind 4, wagmi 2, viem, RainbowKit                                                      |
| `e2e/`       | Playwright tests against a fresh local chain and the production build                                                                  |
| `scripts/`   | Start script, demo data, deployment, coverage check                                                                                    |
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
| Both main flows against the development server     | **2 passed, 0 failed** in 4.9 minutes (`pnpm test:e2e:dev`)                                                                             |
| `pnpm test:e2e:dev`                                | The two main flows against the development server                                                                                       |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Static checks                                                                                                                           |
| `pnpm abi`                                         | Regenerates the typed ABIs after a contract change                                                                                      |

## Test results

From real runs on 29 December 2026, on Windows 11 with Node.js 24.11.1. Nothing here is estimated.

| Check                                                  | Result                                                                                                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract tests                                         | **114 passed, 0 failed**: 88 unit, 16 attack, 6 fuzz (512 runs each) and 4 invariant tests (4,096 calls each)                                                                                              |
| Contract tests, CI profile                             | **114 passed, 0 failed** with 2,000 runs per fuzz test and 24,576 calls per invariant                                                                                                                      |
| Coverage of `contracts/src`                            | **100%** of lines (556/556), statements (694/694), branches (143/143) and functions (82/82)                                                                                                                |
| Slither 0.11.6                                         | **0 high**, 8 medium, 14 low, 11 informational; each one is [explained](docs/SECURITY.md#slither)                                                                                                          |
| Browser tests                                          | **11 passed, 0 failed** in 3.2 minutes: both main flows, refund, settlement, form errors, contract errors, wrong network, a node that does not answer, accessibility in light and dark mode, phone screens |
| Fresh clone                                            | `pnpm install --frozen-lockfile` and `pnpm dev` work; it was running after 92 seconds with all 7 demo jobs. Ctrl+C stopped every process within 2 seconds                                                  |
| GitHub Actions on Ubuntu                               | All four jobs passed: static checks, contract tests with coverage, Slither, and the build with both browser suites                                                                                         |
| Format, lint, type checks, ABI check, production build | pass                                                                                                                                                                                                       |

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
