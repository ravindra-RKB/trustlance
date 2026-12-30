# Decisions

Choices the brief left open, and why each one was made. The rule was: take the simplest option that is secure.

## Jobs and hiring

- **Open jobs use apply, invite, accept, all on-chain.** The client picks an applicant, and the freelancer still has to accept. Nobody can be bound to a job without signing.
- **The client can cancel until the freelancer accepts.** After that, money moves only by approval, timeout, refund after a missed deadline, agreement or a ruling.
- **Job texts are JSON in an event, not in storage.** The contract checks only the size (8 KB). The indexer treats the text as untrusted input. This is far cheaper than storage and needs no IPFS key.
- **At most 20 milestones per job.** Every loop in the contracts has a fixed upper bound, so no job can grow too large to settle.

## Deadlines and review

- **Deadlines are fixed points in time and late submissions are rejected.** The client can extend a deadline. A "late but allowed" state would make the refund right unclear.
- **One submission per milestone.** Replacing work during a review would let a freelancer change what the client is judging. If the work needs changes, both sides can settle or go to court.
- **Submitting is allowed up to and including the deadline; disputing up to and including the end of the review period.** Refunds and claims start one second later, so two rights never overlap.
- **Review period: 1 to 30 days, chosen by the client** and visible to the freelancer before accepting.

## Money

- **Pull payments.** Approvals only credit a balance. Each party withdraws its own money and may choose the recipient, so an address that rejects ETH cannot block anyone, and its owner can still collect.
- **The fee comes out of the freelancer's part only.** Refunds are always free. The rate is capped at 5% in code, starts at 1%, and is fixed for a job when the job is created. `maxFeeBps` protects the client if the fee changes while a transaction is waiting.
- **Fee-on-transfer tokens are rejected** by comparing balances before and after the deposit. Rebasing tokens must not be allowlisted (see [SECURITY.md](SECURITY.md)).
- **Settlement offers cover every open milestone at one percentage.** 0% is a mutual cancellation. A counter makes an offer invalid as soon as any milestone changes, so nobody can accept an offer that now means something else.

## Disputes

- **Only the client opens disputes.** The freelancer does not need to: if the client is silent, the freelancer simply claims.
- **The client pays the jurors' fee (0.01 ETH) when opening a dispute.** It makes empty disputes expensive. The fee is not refunded to a winning client, which keeps the payout simple and predictable.
- **Three jurors, at least two reveals, simple majority.** Three is the smallest panel that has a majority.
- **Every unclear outcome is a 50/50 split:** a tie, fewer than two reveals, or no jurors within three days. A default in favour of one side would reward that side for blocking the vote.
- **A dispute can be opened even with too few jurors or while the randomness service is down.** Anyone can retry the draw, and after three days anyone can close the case. Refusing the dispute would let the review period run out on the client.
- **The pool is frozen while a draw is pending.** Otherwise a juror could leave after seeing the random number and before the draw is executed.
- **The commitment contains the dispute, the juror's address and the vote.** A copied commitment cannot be opened by the copier.
- **Reveals open early when all three votes are in, and a case closes early when all committed votes are revealed.** Nobody waits for a timer that no longer matters.
- **A juror who does not reveal loses the full stake locked in the case.** A minority juror only misses the reward. Slashing honest minority votes would push jurors to guess the majority instead of judging the work.
- **The court has no owner.** Fees, stakes and periods are immutable. The factory address is set once at deployment.

## Reputation

- **Plain contract storage instead of a soulbound NFT.** There is nothing to transfer, approve or display in a wallet, so there is less code and no transfer path to block.
- **A job counts as completed if at least one milestone was approved or resolved.** Cancelled and fully refunded jobs leave no record and cannot be rated.

## Randomness

- **Two adapters behind one small interface.** `MockRandomness` refuses to work on any chain except 31337. `ChainlinkVRFAdapter` is for Sepolia.
- **The two VRF interface files are vendored** from `@chainlink/contracts` 1.5.0 instead of adding the package, which would pull in a large dependency tree for two files. The only change is the pragma.
- **The local app has a "Draw jurors" button.** It plays the role of the randomness service. On Sepolia the page shows that it waits for Chainlink.

## Tooling

- **Foundry comes from npm** (`@foundry-rs/*`), so `pnpm install` is the only setup step on all three systems. `foundry.toml` is in the repository root because Foundry on Windows cannot resolve imports through `../node_modules` during coverage.
- **`node-linker=hoisted`** gives Foundry plain folders instead of symlinks.
- **No dependency may run install scripts** (`onlyBuiltDependencies: []`). Everything needed ships prebuilt, and it closes a common supply-chain attack path.
- **wagmi 2 and TypeScript 5.9 instead of the newest majors.** RainbowKit 2.2 requires wagmi 2, and `eslint-config-next` 16 does not support TypeScript 6 yet.
- **Contracts are deployed one transaction at a time (`--slow`).** Sent together, Anvil sometimes mined them out of order and left the rest queued forever.
- **The start script waits up to five minutes for each part** and says so every 30 seconds. A crash is reported at once; the limit is only for a part that hangs. The first limit of two minutes was too short on a busy computer.
- **A refused Anvil start is repeated, up to five times.** Windows sometimes refuses a free port for a few seconds (`os error 10013`). In one test run, Edge and the indexer were refused in the same second while Anvil was running. A security program that filters local connections is the likely reason, but this is not proven. The start script handles it and says what it is doing.
- **A Sepolia deployment writes a draft first.** Foundry writes the addresses before anything is sent. The file that the apps read is only created after the broadcast succeeded, so a simulation can never leave addresses of contracts that do not exist.
- **The local index is kept in memory.** The local chain is new on every start, so an index on disk would describe jobs that no longer exist. It also starts faster.
- **The local stack runs the indexer with `ponder start`, not `ponder dev`.** The hot reload of `ponder dev` can close the in-memory database while a sync task still writes to it, which ends the whole stack. The price is a restart of `pnpm dev` after a change to the indexer. The web app still reloads by itself.
- **On Windows the project folder must have a path of 120 characters or fewer.** Node.js cannot read package files behind paths of 260 characters or more. `pnpm dev` checks this first and explains it.

## Web app

- **Settings are read when the server starts,** not at build time. One build runs against any deployment, and the end-to-end tests use the real production build.
- **The two main flows are also tested against the development server** (`pnpm test:e2e:dev`). React runs effects twice there, which once closed every confirmation dialog while all tests of the production build passed.
- **Demo wallets forward to Anvil's unlocked accounts.** They announce themselves like browser extensions (EIP-6963) and contain no private key. They exist only on chain 31337. Like a real wallet they know their own chain, so one lost request to the node cannot disconnect anyone after a reload.
- **Buttons follow the contract, lists follow the indexer.** The indexer can lag, so the app reads the contract before it offers an action, and it uses the time of the latest block instead of the computer's clock.
- **Amounts that other people can change are read again right before signing.** If a client approves another milestone while the withdraw dialog is open, the dialog shows the new amount and asks again. Otherwise the text would promise less than the contract pays.
- **The vote commitment is computed in the browser.** Calling the contract's `hashVote` through an RPC provider would show the provider the vote.
- **The secret code of a vote is saved before signing** in the browser's local storage, and the juror can copy a backup. A vote on the chain without its code could never be revealed.
- **IPFS upload is off unless `PINATA_JWT` is set.** The key stays on the server, files are limited to 10 MB, and only requests from the same website are accepted.
- **Proof of funds reads the contracts from the visitor's browser,** not from the indexer. The indexer only supplies the list of jobs, and the page compares its length with the factory's own counter, so a job that is left out is noticed. All numbers are read at the same block. The page checks the newest 50 jobs.
- **The bell has no server and stores nothing.** It is computed from the same data as the dashboards, so it can never disagree with them. The price is that there are no messages while the app is closed.
- **Statements show exact amounts,** with every decimal, and say that they are not tax invoices. The indexer calculates the fee with the rounding of `Escrow._release`; a browser test compares the result with the `Credited` events of the contract.
- **Text from other users is made safe in the CSV file.** A job title that starts with `=`, `+`, `-` or `@` would run as a formula in a spreadsheet, so it gets an apostrophe in front.
- **Drafts of new jobs stay in the browser's local storage** and are deleted once the job is funded. Templates contain parts in square brackets, and the form does not continue while one of them is left.
- **A divided budget never loses money to rounding.** Every part is cut to four decimals (two for the test dollar), and the last milestone gets the rest.

## README films

- **Animated WebP files in the repository,** because GitHub plays them inside a README without a click. GitHub has no player for MP4 files in a repository, so those are offered as downloads. Visitors who prefer less motion get a still picture.
- **The two app films consist of real screenshots** of real transactions on a local chain (`scripts/videos/record.mjs`). Only the cursor, the zoom and the captions are added afterwards. The first film is an animation that explains the idea.
