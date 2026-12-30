# Security

> **These contracts are unaudited and for test networks only.** Never use them with real money. The deploy script refuses every chain except Anvil (31337) and Sepolia (11155111).

## What is protected

1. **Money in an escrow.** It may only reach the client, the freelancer, or the treasury (as a fee of at most 5%).
2. **Stakes and fees in the court.** Every juror can get back all stake that is not locked in a case or slashed.
3. **The result of a dispute.** Neither party, nor a single juror, nor the platform may decide it alone.
4. **The reputation record.** Only completed jobs create entries, and nobody can change them later.

## Who can do what

| Actor          | Can                                                                                                        | Cannot                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Client         | Fund, invite, approve, dispute during the review period, take back a milestone after a missed deadline     | Take money back while the freelancer is on time or work is in review                               |
| Freelancer     | Apply, accept, deliver, claim after the review period                                                      | Deliver late, change a delivery, claim during the review period                                    |
| Juror          | Vote once per case they were drawn for                                                                     | Pick cases, see other votes before revealing, leave while a draw is pending                        |
| Platform owner | Set the fee for new jobs (0 to 5%), change the treasury for new jobs, allowlist tokens, pause **new** jobs | Touch, freeze or redirect money in any existing job; change the court, a stake, a vote or a rating |
| Anyone         | Close a case that is ready, retry a failed draw                                                            | Anything else                                                                                      |

The court, the reputation contract and every escrow have no owner and cannot be upgraded.

## Threat model

| Threat                                                 | Defence                                                                                           | Test                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Reentrancy while paying out                            | State changes before every transfer, `ReentrancyGuardTransient`, pull payments                    | `test_ReentrantReceiver_*`, `test_ReentrantJuror_IsPaidOnlyOnce`, `test_HookToken_CannotReenterFactoryOrEscrow` |
| A receiver that rejects ETH blocks others              | Payouts only credit a balance; each account withdraws alone and can name another recipient        | `test_RejectingReceiver_*`, `test_RejectingClient_*`, `test_RejectingJuror_*`                                   |
| Fee-on-transfer or misbehaving tokens                  | Allowlist, balance check around the deposit, `SafeERC20`                                          | `test_FeeOnTransferToken_IsRejected`, `test_FalseReturningToken_IsRejected`, `test_NoReturnToken_Works`         |
| Copying another juror's vote                           | Commit-reveal; the commitment contains the juror's address and the dispute                        | `test_VoteCopying_*`, `test_VoteReplay_*`                                                                       |
| Changing the juror pool after seeing the random number | Withdrawals of stake are blocked while a draw is pending; later stakers are outside the snapshot  | `test_DrawFrontRunning_PoolIsFrozenForTheDraw`                                                                  |
| Parties judging their own case                         | Client and freelancer are skipped during the draw                                                 | unit and fuzz tests                                                                                             |
| A malicious or stolen owner key                        | The owner has no function that reaches an escrow or the court                                     | `test_MaliciousOwner_CannotTakeOrFreezeFunds`                                                                   |
| Unauthorized calls                                     | Role checks on every state-changing function                                                      | `test_UnauthorizedCalls_AreAllRejected`                                                                         |
| A fee change while `createJob` is waiting              | `maxFeeBps` in the call                                                                           | unit tests                                                                                                      |
| Accepting an offer that changed                        | The offer has a counter that every milestone change invalidates                                   | unit tests                                                                                                      |
| Money stuck in a dispute                               | Tie, too few reveals or no draw within three days end in a 50/50 split; anyone can close the case | unit, fuzz and invariant tests                                                                                  |
| Running out of gas in the VRF callback                 | At most 64 draw attempts, worst case measured with a pool of 65 jurors                            | `test_Draw_WorstCaseFitsTheCallbackGasLimit`                                                                    |

## Invariants

Checked by Foundry after random sequences of calls from many actors. At the end of every sequence the test also empties each escrow completely.

1. An escrow always holds enough to pay everything it owes.
2. No milestone is paid twice, and a final state is never left.
3. Everything deposited is still in the escrow or was withdrawn by someone who was credited for it.
4. The court can always return every stake and pay every ETH credit.

## Trust assumptions

- **Allowlisted tokens are honest.** The owner must not allow tokens that rebase, can be paused or can freeze accounts. A bad token harms only jobs paid in that token.
- **Chainlink VRF is random and answers.** If it does not answer, disputes end in a split after three days. The VRF subscription must hold enough LINK.
- **Most drawn jurors are honest.** Two of three jurors decide a case.
- **Block timestamps are roughly right.** Deadlines are measured in days, so a shift of some seconds does not matter.
- **The deployer links the contracts correctly.** `setFactory` and `setConsumer` work once. The deploy script does both in the same run, and the links can be checked on-chain.

## Known limits

- **On a testnet, stakes have no real value.** The juror token has a public faucet, so one person can run many jurors. The incentives work only if the stake is worth something.
- **Parties can stake through other addresses.** The court excludes the two addresses of the job, not the people behind them.
- **Bribery is possible.** Two jurors who do not reveal force a 50/50 split. They lose their stake, so a bribe has to be larger than two stakes.
- **Reputation can be faked with two own wallets.** It proves that money moved through completed jobs, not who took part. The cost is the platform fee plus gas.
- **Only the client can open a dispute.** A freelancer who is asked for a settlement can wait and claim after the review period.
- **A disputed milestone is judged as a whole.** Jurors choose a side; they cannot choose a percentage.
- **Withdrawing stake can be delayed** while a draw is pending, for up to three days if the randomness service is down. New disputes can extend this.
- **Other cases can change who is eligible during a draw.** If another case closes or draws jurors between the random number and the draw, a juror's locked stake changes. This can change who is picked, but nobody can steer it without control over the random number.
- **ETH that is forced into an escrow stays there.** It is not counted and does not affect any payment.
- **Work links are not checked.** A link can go dead. The stored fingerprint proves which file was delivered only if both sides keep the file.
- **Texts are public forever.** Job descriptions, applications, dispute reasons and statements are part of the chain's history.
- **The indexer is a convenience.** If it is wrong or offline, lists are wrong or empty, but the money is not affected. The app reads the contract before it offers an action. Payment statements and CSV files come from the indexer; each line names its transaction, so it can be checked.
- **The proof of funds page checks the newest 50 jobs** and trusts the network node the app is connected to. A dishonest node could show wrong balances. Anyone can repeat the check with a node of their own.
- **The IPFS upload route has no rate limit** apart from the size limit and the same-website check. Put a limit in front of it before enabling it on a public server.

## Slither

Slither 0.11.6 reports **0 high, 8 medium, 14 low and 11 informational** findings for `contracts/src`. Each one was read and is explained here. `slither.config.json` leaves out findings inside OpenZeppelin, and CI fails on any high finding.

| Finding                             | Where                                                        | Assessment                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `divide-before-multiply` (3)        | `Escrow._release`, `DisputeCourt._settleJurors`              | Intended. The fee is taken from the already rounded share, and remainders are computed by multiplying back, so the parts always add up to the total. The invariants check this. |
| `uninitialized-local` (5)           | counters and flags in `Escrow`, `DisputeCourt`, `Reputation` | Intended. Solidity sets them to zero or false, which is the start value they need.                                                                                              |
| `timestamp` (10)                    | every deadline check                                         | Needed. All periods are at least one day, so the few seconds a block producer can shift do not matter.                                                                          |
| `events-access`, `events-maths` (2) | `Escrow.initialize`                                          | Covered. The factory emits `JobCreated` and `JobTerms` with the same values in the same transaction.                                                                            |
| `reentrancy-benign` (1)             | `DisputeCourt._requestDraw`                                  | Safe. The randomness contract is fixed at deployment, every entry point has a reentrancy guard, and the request id is only known after the call.                                |
| `reentrancy-events` (1)             | `ChainlinkVRFAdapter.requestRandomness`                      | Safe. Only an event follows the call to the fixed coordinator. The event needs the returned id.                                                                                 |
| `costly-loop` (9)                   | `_release`, `_refund`, `_resolve` during a settlement        | Accepted. The loop runs over at most 20 milestones.                                                                                                                             |
| `low-level-calls` (2)               | `Escrow.withdraw`, `DisputeCourt.withdrawEth`                | Needed to send ETH to contract wallets. The result is checked, and state is updated first.                                                                                      |

## Reporting a problem

This is a portfolio project without a bounty. Please open an issue in the repository.
