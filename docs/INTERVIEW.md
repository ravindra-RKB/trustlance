# Interview questions

Fifteen questions this project is likely to raise, with answers that match the code. File names point to the place to open while answering.

### 1. What happens on-chain when a client posts a job?

`EscrowFactory.createJob` checks the milestones, the review period, the token and the fee limit, creates a minimal clone of `Escrow`, initializes it with fixed terms and moves the full amount into it. Then it emits `JobCreated` and `JobTerms`. The clone is a real contract with its own balance, so the money of one job is never mixed with another.

_Code: `contracts/src/EscrowFactory.sol`, `Escrow.initialize`._

### 2. Why minimal clones instead of one big contract or a full deployment per job?

A single contract would hold everyone's money, so one accounting bug could drain all jobs. A full deployment per job isolates the money but costs far more gas. An EIP-1167 clone is a tiny proxy that delegates to one implementation: isolated storage and balance, cheap creation. The implementation is fixed, so it is not upgradeable, and OpenZeppelin's `Initializable` makes sure each clone is initialized once and the implementation itself never.

### 3. How do you prevent reentrancy?

In three layers. First, state changes before every transfer: `withdraw` sets the credit to zero, then sends. Second, `ReentrancyGuardTransient` on the functions that move money or call other contracts. Third, pull payments: approving a milestone only credits a balance and calls no receiver. The attack tests use a receiver that calls back into `withdraw` and `claimAfterReview`, and a token with transfer hooks.

_Code: `Escrow.withdraw`, `contracts/test/attack/Attacks.t.sol`._

### 4. What if the freelancer's address is a contract that rejects ETH?

Nothing blocks. The approval still succeeds because it only credits a balance. The freelancer's own withdrawal reverts, and they can call `withdraw(to)` with another recipient. The client's money and the other milestones are not affected.

### 5. Can the platform owner steal or freeze funds?

No. The owner's powers are all in the factory: the fee for new jobs (hard maximum 5%), the treasury for new jobs, the token allowlist and a pause that only affects `createJob`. An escrow copies the fee, treasury and token when it is created and has no owner function. The court has no owner at all. `test_MaliciousOwner_CannotTakeOrFreezeFunds` uses every owner function and then completes a running job. Users do not have to believe any of this: the page `/proof` compares, from their own browser, what each contract holds with what it owes.

### 6. Why commit-reveal voting?

On a public chain, plain votes are visible, so later jurors could copy the majority to collect the reward without reading the case. With commit-reveal, a juror first publishes `keccak256(disputeId, juror, vote, salt)` and reveals the vote and the salt later. The random salt prevents guessing between two options, and the juror's address in the hash makes a copied commitment useless to anyone else.

_Code: `DisputeCourt.commitVote`, `revealVote`, `hashVote`._

### 7. What happens on a tie, or if jurors do not show up?

If fewer than two votes are revealed, or the votes are equal, the ruling is a 50/50 split. If no jurors can be drawn within three days, the case can also be closed as a split. `finalize` can be called by anyone, so no single person can hold the money hostage. Jurors who do not reveal lose the stake locked for the case, and it goes to those who did their job.

### 8. How are jurors picked, and can someone manipulate it?

The court asks a randomness provider for one number. It then hashes that number with a counter to pick three different jurors from the pool, skips the client and the freelancer, and skips jurors without enough free stake. While a request is pending nobody can withdraw stake, new jurors are outside the snapshot, and the request cannot be repeated. So nobody can react to the number after seeing it. On Sepolia the number comes from Chainlink VRF; the mock works only on chain 31337.

_Code: `DisputeCourt._selectJurors`, `contracts/src/randomness/`._

### 9. Why did you not use the block hash for randomness?

A block producer can influence it, and the caller of the transaction can simulate the result and only send the transaction when they like the jurors. VRF gives a number with a proof that is checked on-chain, delivered in a later transaction.

### 10. What do your invariant tests prove that unit tests do not?

Unit tests check the sequences I thought of. The invariant tests run random sequences from many actors, including time jumps, disputes and settlements, and check after each call that an escrow can pay everything it owes, that no milestone is paid twice, that money is conserved, and that the court is solvent. At the end of each run every escrow is emptied completely, which would fail if any amount were missing. They do not prove correctness for all inputs; that would need formal verification.

_Code: `contracts/test/invariant/`._

### 11. What was the hardest bug you found?

Three good examples. All browser tests passed, but in `pnpm dev` no confirmation dialog stayed open, so nobody could sign anything. The tests ran against the production build. In development React runs every effect twice, so the dialog opened, closed and opened again, and the late `close` event of the first round then removed it. Logging the order of events proved it. The handler now ignores that event while the dialog is open, and the two main flows also run against the development server.

The invariant tests failed after a long random sequence, which looked like a contract bug. The cause was the test itself: when a call reverted, `vm.startPrank` stayed active and clashed with the next action. Pranks for a single call fixed it. In the start script, Foundry sent all deployment transactions at once and Anvil sometimes mined them out of order, leaving three in the queue forever. I found it by reading the transaction pool of the frozen node, and fixed it by sending them one by one.

### 12. Why an indexer? Why not read everything from the contracts?

Contracts are good at checking rules and bad at answering questions such as "open design jobs, newest first". Ponder reads the events into a database and offers a typed API for lists, search and history. Job texts exist only in events, which saves storage gas. For anything that involves money the app still reads the contract directly, because an indexer can lag. The proof of funds page goes one step further. It takes only the list of jobs from the indexer, reads all amounts from the contracts at one block, and compares the length of the list with the factory's counter.

_Code: `indexer/src/index.ts`, `web/src/lib/hooks.ts`, `web/src/components/proof-view.tsx`._

### 13. How does the app protect users before they sign?

Every transaction goes through one dialog that says in plain words what will happen and lists each amount with its source and destination. The call is simulated first, so most errors appear before the wallet opens, and custom errors are translated into sentences. The texts and the calls are built in the same file, and the amounts use the same rounding as the contract.

_Code: `web/src/lib/actions.ts`, `web/src/components/tx.tsx`, `web/src/lib/errors.ts`._

### 14. How do you handle strange ERC-20 tokens?

Only allowlisted tokens are accepted. Transfers use `SafeERC20`, which handles tokens that return nothing and rejects those that return false. The factory compares the escrow's balance before and after the deposit, so a token that takes a fee is refused. It compares the difference instead of the absolute balance, because clone addresses are predictable and someone could send dust there in advance to block a job. Rebasing tokens are a known limit and must not be allowlisted.

### 15. What would you change before using it with real money?

An independent audit first. Then a juror token with real value, appeals with a larger jury, and a multisig with a timelock as owner. I would also add a rate limit to the upload route, run the indexer on Postgres with several RPC providers, and monitor the VRF subscription. The full list of limits is in [SECURITY.md](SECURITY.md).
