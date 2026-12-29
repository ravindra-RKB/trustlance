/**
 * Every transaction the app can send, described in plain words. The dialog shows `effects` and `moves` before
 * anything is signed, so this file is the one place to check that the words match the contract call.
 */
import {
  disputeCourtAbi,
  escrowAbi,
  escrowFactoryAbi,
  mockRandomnessAbi,
  reputationAbi,
  testTokenAbi,
} from "@trustlance/contracts/abi";
import { type Address, erc20Abi, type Hex, parseEventLogs, zeroAddress } from "viem";
import type { TxPlan, TxStep } from "@/components/tx";
import type { AppConfig } from "./config";
import { formatDate, formatDuration, percent, shortAddress } from "./format";
import { money, type Token } from "./hooks";
import { type SavedVote, VOTE, voteCommitment } from "./votes";

const BPS = 10_000n;

/** Same rounding as Escrow._release, so the amounts shown are exactly the amounts credited. */
export function splitPayment(amount: bigint, freelancerBps: number, feeBps: number) {
  const gross = (amount * BigInt(freelancerBps)) / BPS;
  const fee = (gross * BigInt(feeBps)) / BPS;
  return { toClient: amount - gross, toFreelancer: gross - fee, fee };
}

const ON_ESCROW = "this job's escrow contract";
const BALANCE_NOTE = "They can withdraw it from the escrow at any time.";

const escrowStep = (
  escrow: Address,
  label: string,
  functionName: string,
  args: readonly unknown[] = [],
  value?: bigint,
): TxStep => ({ label, address: escrow, abi: escrowAbi, functionName, args, value });

const approveStep = (token: Address, symbol: string, spender: Address, amount: bigint): TxStep => ({
  label: `Allow the contract to take ${symbol}`,
  address: token,
  abi: erc20Abi,
  functionName: "approve",
  args: [spender, amount],
});

// ----------------------------------------------------------------------- jobs

export type JobDraft = {
  title: string;
  description: string;
  category: string;
  skills: string[];
  milestones: { title: string; amount: bigint; deadline: number }[];
  reviewDays: number;
  freelancer: Address | null;
};

export function createJobPlan(
  config: AppConfig,
  draft: JobDraft,
  token: Token,
  feeBps: number,
  allowance: bigint,
): TxPlan {
  const { factory } = config.contracts;
  const total = draft.milestones.reduce((sum, milestone) => sum + milestone.amount, 0n);
  const steps: TxStep[] = [];
  if (token.address && allowance < total) {
    steps.push(approveStep(token.address, token.symbol, factory, total));
  }
  steps.push({
    label: "Create the job and lock the money",
    address: factory,
    abi: escrowFactoryAbi,
    functionName: "createJob",
    value: token.address ? 0n : total,
    args: [
      {
        freelancer: draft.freelancer ?? zeroAddress,
        token: token.address ?? zeroAddress,
        reviewPeriod: draft.reviewDays * 86_400,
        maxFeeBps: feeBps,
        amounts: draft.milestones.map((milestone) => milestone.amount),
        deadlines: draft.milestones.map((milestone) => BigInt(milestone.deadline)),
        metadata: JSON.stringify({
          title: draft.title,
          description: draft.description,
          category: draft.category,
          skills: draft.skills,
          milestones: draft.milestones.map((milestone) => milestone.title),
        }),
      },
    ],
  });
  return {
    title: "Fund this job",
    effects: [
      "A new escrow contract is created for this job, and the full amount is locked in it.",
      draft.freelancer
        ? `${shortAddress(draft.freelancer)} is invited and can accept the job.`
        : "Freelancers can apply, and you choose one of them.",
      "Until a freelancer accepts, you can cancel and get everything back.",
    ],
    moves: [{ amount: money(total, token), from: "your wallet", to: "the escrow contract" }],
    warning: "The job text is public and stays on the chain. Do not include anything private.",
    confirmLabel: `Lock ${money(total, token)}`,
    steps,
    success: "Your job is live and the money is locked in its escrow.",
    onSuccess: (receipt) => {
      const [created] = parseEventLogs({
        abi: escrowFactoryAbi,
        eventName: "JobCreated",
        logs: receipt.logs.filter((log) => log.address.toLowerCase() === factory.toLowerCase()),
      });
      if (created) return { href: `/jobs/${created.args.escrow}`, label: "Open the job" };
    },
  };
}

export const applyPlan = (escrow: Address, message: string): TxPlan => ({
  title: "Apply for this job",
  effects: [
    "Your address and your message are added to the public list of applicants.",
    "The client can then invite you. You are not bound to anything until you accept.",
  ],
  moves: [],
  confirmLabel: "Send application",
  steps: [escrowStep(escrow, "Send application", "applyForJob", [message])],
  success: "The client can now see your application.",
});

export const invitePlan = (escrow: Address, freelancer: Address): TxPlan => ({
  title: "Invite this freelancer",
  effects: [
    `${shortAddress(freelancer)} can accept the job from now on.`,
    "Applications close. You can withdraw the invitation as long as it is not accepted.",
  ],
  moves: [],
  confirmLabel: "Send invitation",
  steps: [escrowStep(escrow, "Send invitation", "inviteFreelancer", [freelancer])],
  success: "The invitation is out. The job starts when the freelancer accepts.",
});

export const withdrawInvitationPlan = (escrow: Address): TxPlan => ({
  title: "Withdraw the invitation",
  effects: ["The freelancer can no longer accept.", "The job is open to applications again."],
  moves: [],
  confirmLabel: "Withdraw invitation",
  steps: [escrowStep(escrow, "Withdraw invitation", "inviteFreelancer", [zeroAddress])],
  success: "The invitation is withdrawn and the job is open again.",
});

export const acceptJobPlan = (escrow: Address, reviewPeriod: number, feeBps: number): TxPlan => ({
  title: "Accept this job",
  effects: [
    "You become the freelancer of this job, and its deadlines apply to you.",
    `After each delivery the client has ${formatDuration(reviewPeriod)} to review. If they stay silent, you can claim the payment.`,
    `The platform keeps ${percent(feeBps)} of what you earn. This rate is fixed for this job.`,
    "If you miss a deadline, the client can take that milestone's money back.",
  ],
  moves: [],
  confirmLabel: "Accept job",
  steps: [escrowStep(escrow, "Accept job", "acceptJob")],
  success: "The job is yours. The money for every milestone is already locked.",
});

export const cancelJobPlan = (escrow: Address, total: bigint, token: Token): TxPlan => ({
  title: "Cancel this job",
  effects: [
    "The job closes for good.",
    "The full amount is credited to you inside the escrow. Withdraw it in a second step.",
  ],
  moves: [{ amount: money(total, token), from: "locked", to: "your balance in the escrow" }],
  confirmLabel: "Cancel job",
  steps: [escrowStep(escrow, "Cancel job", "cancelUnaccepted")],
  success: "The job is cancelled. You can withdraw your money now.",
});

// ----------------------------------------------------------------- milestones

type MilestoneRef = { position: number; title: string; amount: bigint };

export const submitWorkPlan = (
  escrow: Address,
  milestone: MilestoneRef,
  link: string,
  contentHash: Hex,
  reviewPeriod: number,
): TxPlan => ({
  title: `Deliver “${milestone.title}”`,
  effects: [
    `Your link becomes public: ${link}`,
    "A fingerprint of the delivery is stored on the chain, so you can prove later what you delivered.",
    `The client has ${formatDuration(reviewPeriod)} to approve or dispute. After that you can claim the payment.`,
  ],
  moves: [],
  warning: "You cannot change a delivery afterwards. Check that the link works for other people.",
  confirmLabel: "Deliver work",
  steps: [escrowStep(escrow, "Deliver work", "submitWork", [BigInt(milestone.position), link, contentHash])],
  success: "Your work is delivered and the review period has started.",
});

function releaseMoves(amount: bigint, freelancerBps: number, feeBps: number, token: Token) {
  const { toClient, toFreelancer, fee } = splitPayment(amount, freelancerBps, feeBps);
  return [
    {
      amount: money(toFreelancer, token),
      from: ON_ESCROW,
      to: "the freelancer's balance",
      value: toFreelancer,
    },
    { amount: money(toClient, token), from: ON_ESCROW, to: "the client's balance", value: toClient },
    { amount: money(fee, token), from: ON_ESCROW, to: "the platform (fee)", value: fee },
  ]
    .filter((move) => move.value > 0n)
    .map(({ amount: text, from, to }) => ({ amount: text, from, to }));
}

export const approvePlan = (
  escrow: Address,
  milestone: MilestoneRef,
  token: Token,
  feeBps: number,
): TxPlan => ({
  title: `Approve “${milestone.title}”`,
  effects: [
    "You confirm that you are happy with the delivered work.",
    `The freelancer is paid for this milestone. ${BALANCE_NOTE}`,
  ],
  moves: releaseMoves(milestone.amount, 10_000, feeBps, token),
  warning: "This cannot be undone. After approval there is no dispute and no refund for this milestone.",
  confirmLabel: "Approve and pay",
  steps: [escrowStep(escrow, "Approve and pay", "approve", [BigInt(milestone.position)])],
  success: `“${milestone.title}” is approved and the freelancer is paid.`,
});

export const claimPlan = (
  escrow: Address,
  milestone: MilestoneRef,
  token: Token,
  feeBps: number,
): TxPlan => ({
  title: `Claim “${milestone.title}”`,
  effects: [
    "The client did not answer within the review period, so the payment is yours.",
    "The money is credited to you inside the escrow. Withdraw it in a second step.",
  ],
  moves: releaseMoves(milestone.amount, 10_000, feeBps, token),
  confirmLabel: "Claim payment",
  steps: [escrowStep(escrow, "Claim payment", "claimAfterReview", [BigInt(milestone.position)])],
  success: "The payment is yours. You can withdraw it now.",
});

export const extendDeadlinePlan = (escrow: Address, milestone: MilestoneRef, deadline: number): TxPlan => ({
  title: `Give more time for “${milestone.title}”`,
  effects: [
    `The new deadline is ${formatDate(deadline)}.`,
    "Until then you cannot take this milestone's money back on your own.",
  ],
  moves: [],
  confirmLabel: "Extend deadline",
  steps: [
    escrowStep(escrow, "Extend deadline", "extendDeadline", [BigInt(milestone.position), BigInt(deadline)]),
  ],
  success: `The deadline is now ${formatDate(deadline)}.`,
});

export const refundPlan = (escrow: Address, milestone: MilestoneRef, token: Token): TxPlan => ({
  title: `Take back “${milestone.title}”`,
  effects: [
    "The deadline passed without a delivery, so this milestone is closed.",
    "The money is credited to you inside the escrow. Withdraw it in a second step.",
  ],
  moves: [{ amount: money(milestone.amount, token), from: ON_ESCROW, to: "your balance" }],
  confirmLabel: "Take money back",
  steps: [escrowStep(escrow, "Take money back", "refundExpired", [BigInt(milestone.position)])],
  success: "The milestone is refunded. You can withdraw your money now.",
});

// ------------------------------------------------------------------- disputes

export const openDisputePlan = (
  escrow: Address,
  milestone: MilestoneRef,
  reason: string,
  arbitrationFee: bigint,
  eth: Token,
): TxPlan => ({
  title: `Dispute “${milestone.title}”`,
  effects: [
    "Three randomly drawn jurors look at the work and vote. Their decision is final.",
    "If you win, the milestone is refunded to you. If you lose, the freelancer is paid.",
    "Without a clear result the money is split in half.",
    "Your reason and the work link become public.",
  ],
  moves: [{ amount: money(arbitrationFee, eth), from: "your wallet", to: "the jurors, as their fee" }],
  warning: "You do not get the jurors' fee back, even if you win. Agreeing on a split costs nothing.",
  confirmLabel: "Open dispute",
  steps: [
    escrowStep(escrow, "Open dispute", "openDispute", [BigInt(milestone.position), reason], arbitrationFee),
  ],
  success: "The dispute is open. Jurors are drawn next.",
});

export const evidencePlan = (escrow: Address, position: number, text: string): TxPlan => ({
  title: "Add a statement for the jurors",
  effects: ["Your statement is published with the case and cannot be edited or removed."],
  moves: [],
  confirmLabel: "Publish statement",
  steps: [escrowStep(escrow, "Publish statement", "submitEvidence", [BigInt(position), text])],
  success: "The jurors can read your statement now.",
});

// ----------------------------------------------------------------- settlement

/** Adds up what an offer pays, milestone by milestone, with the contract's rounding. */
export function settlementTotals(amounts: bigint[], freelancerBps: number, feeBps: number) {
  return amounts
    .map((amount) => splitPayment(amount, freelancerBps, feeBps))
    .reduce(
      (sum, part) => ({
        toClient: sum.toClient + part.toClient,
        toFreelancer: sum.toFreelancer + part.toFreelancer,
        fee: sum.fee + part.fee,
      }),
      { toClient: 0n, toFreelancer: 0n, fee: 0n },
    );
}

export const proposeSettlementPlan = (escrow: Address, bps: number): TxPlan => ({
  title: bps === 0 ? "Offer to cancel" : "Offer a split",
  effects: [
    `You offer that the freelancer gets ${percent(bps)} and the client ${percent(10_000 - bps)} of every open milestone.`,
    "Nothing changes until the other side accepts. A new offer replaces the old one.",
    "Milestones that jurors are deciding on are not part of the offer.",
  ],
  moves: [],
  confirmLabel: "Send offer",
  steps: [escrowStep(escrow, "Send offer", "proposeSettlement", [bps])],
  success: "Your offer is out. The other side can accept it now.",
});

export const withdrawSettlementPlan = (escrow: Address): TxPlan => ({
  title: "Withdraw your offer",
  effects: ["The other side can no longer accept it."],
  moves: [],
  confirmLabel: "Withdraw offer",
  steps: [escrowStep(escrow, "Withdraw offer", "withdrawSettlement")],
  success: "Your offer is withdrawn.",
});

export function acceptSettlementPlan(
  escrow: Address,
  offer: { nonce: bigint; freelancerBps: number },
  openAmounts: bigint[],
  feeBps: number,
  token: Token,
): TxPlan {
  const totals = settlementTotals(openAmounts, offer.freelancerBps, feeBps);
  return {
    title: offer.freelancerBps === 0 ? "Agree to cancel" : "Agree to the split",
    effects: [
      `Every open milestone is closed: ${percent(offer.freelancerBps)} goes to the freelancer and ${percent(10_000 - offer.freelancerBps)} back to the client.`,
      "The money is credited inside the escrow, where each side can withdraw it.",
    ],
    moves: [
      {
        amount: money(totals.toFreelancer, token),
        from: ON_ESCROW,
        to: "the freelancer's balance",
        value: totals.toFreelancer,
      },
      {
        amount: money(totals.toClient, token),
        from: ON_ESCROW,
        to: "the client's balance",
        value: totals.toClient,
      },
      { amount: money(totals.fee, token), from: ON_ESCROW, to: "the platform (fee)", value: totals.fee },
    ]
      .filter((move) => move.value > 0n)
      .map(({ amount, from, to }) => ({ amount, from, to })),
    warning: "This is final. Neither side can dispute these milestones afterwards.",
    confirmLabel: "Accept offer",
    steps: [escrowStep(escrow, "Accept offer", "acceptSettlement", [offer.nonce, offer.freelancerBps])],
    success: "The open milestones are settled as agreed.",
  };
}

// ----------------------------------------------------------- money and ratings

export const withdrawPlan = (
  escrow: Address,
  amount: bigint,
  token: Token,
  to: Address,
  me: Address,
): TxPlan => ({
  title: "Withdraw your money",
  effects: [
    to.toLowerCase() === me.toLowerCase()
      ? "Everything credited to you in this escrow is sent to your wallet."
      : `Everything credited to you in this escrow is sent to ${to}.`,
  ],
  moves: [
    {
      amount: money(amount, token),
      from: ON_ESCROW,
      to: to.toLowerCase() === me.toLowerCase() ? "your wallet" : shortAddress(to),
    },
  ],
  warning:
    to.toLowerCase() === me.toLowerCase()
      ? undefined
      : "Check the address. A transfer to a wrong address is lost.",
  confirmLabel: `Withdraw ${money(amount, token)}`,
  steps: [escrowStep(escrow, "Withdraw", "withdraw", [to])],
  success: `${money(amount, token)} is on its way out of the escrow and confirmed.`,
  live: {
    amount,
    address: escrow,
    abi: escrowAbi,
    functionName: "credits",
    args: [me],
    replan: (current) => withdrawPlan(escrow, current, token, to, me),
  },
});

export const ratePlan = (config: AppConfig, escrow: Address, stars: number, comment: string): TxPlan => ({
  title: "Rate this job",
  effects: [
    `You give ${stars} out of 5 stars. The rating appears on the other side's public profile.`,
    "You can rate each job once. Nobody can edit or remove a rating, not even you.",
  ],
  moves: [],
  confirmLabel: "Publish rating",
  steps: [
    {
      label: "Publish rating",
      address: config.contracts.reputation,
      abi: reputationAbi,
      functionName: "rate",
      args: [escrow, stars, comment],
    },
  ],
  success: "Your rating is published.",
});

// ---------------------------------------------------------------------- jurors

export const faucetPlan = (token: Address, symbol: string, amount: string): TxPlan => ({
  title: `Get test ${symbol}`,
  effects: [`The test token contract creates ${amount} for you. It has no value outside this test.`],
  moves: [{ amount, from: `the ${symbol} faucet`, to: "your wallet" }],
  confirmLabel: `Get ${symbol}`,
  steps: [{ label: `Get ${symbol}`, address: token, abi: testTokenAbi, functionName: "faucet" }],
  success: `${amount} is in your wallet.`,
});

export function stakePlan(
  config: AppConfig,
  amount: bigint,
  allowance: bigint,
  token: Token,
  perCase: bigint,
): TxPlan {
  const { court, stakeToken } = config.contracts;
  const steps: TxStep[] = [];
  if (allowance < amount) steps.push(approveStep(stakeToken, token.symbol, court, amount));
  steps.push({ label: "Stake", address: court, abi: disputeCourtAbi, functionName: "stake", args: [amount] });
  return {
    title: "Stake to become a juror",
    effects: [
      "You can be drawn for disputes. A higher stake makes that more likely.",
      `Each case locks ${money(perCase, token)} until it is decided.`,
      "You can take back any stake that is not locked in a case.",
    ],
    moves: [{ amount: money(amount, token), from: "your wallet", to: "the court contract" }],
    warning: `If you are drawn and do not reveal a vote in time, you lose ${money(perCase, token)}.`,
    confirmLabel: `Stake ${money(amount, token)}`,
    steps,
    success: "Your stake is in. You can now be drawn for disputes.",
  };
}

const courtStep = (
  config: AppConfig,
  label: string,
  functionName: string,
  args: readonly unknown[],
  gas?: bigint,
): TxStep => ({ label, address: config.contracts.court, abi: disputeCourtAbi, functionName, args, gas });

export const unstakePlan = (config: AppConfig, amount: bigint, token: Token): TxPlan => ({
  title: "Take back your stake",
  effects: ["Your chance of being drawn drops, or ends if nothing stays staked."],
  moves: [{ amount: money(amount, token), from: "the court contract", to: "your wallet" }],
  confirmLabel: `Take back ${money(amount, token)}`,
  steps: [courtStep(config, "Take back stake", "unstake", [amount])],
  success: `${money(amount, token)} is back in your wallet.`,
});

export const withdrawFeesPlan = (config: AppConfig, amount: bigint, eth: Token, me: Address): TxPlan => ({
  title: "Withdraw your court balance",
  effects: ["Fees the court owes you are sent to your wallet."],
  moves: [{ amount: money(amount, eth), from: "the court contract", to: "your wallet" }],
  confirmLabel: `Withdraw ${money(amount, eth)}`,
  steps: [courtStep(config, "Withdraw", "withdrawEth", [me])],
  success: `${money(amount, eth)} is in your wallet.`,
  live: {
    amount,
    address: config.contracts.court,
    abi: disputeCourtAbi,
    functionName: "ethCredits",
    args: [me],
    replan: (current) => withdrawFeesPlan(config, current, eth, me),
  },
});

const sideName = (vote: SavedVote) => (vote.choice === "client" ? "client" : "freelancer");

export const commitVotePlan = (
  config: AppConfig,
  disputeId: number,
  juror: Address,
  vote: SavedVote,
  revealPeriod: number,
): TxPlan => ({
  title: "Cast your hidden vote",
  effects: [
    `You vote for the ${sideName(vote)}. Only a sealed version is published, so nobody can see or copy it.`,
    `When voting ends you have ${formatDuration(revealPeriod)} to come back and reveal it.`,
    "You cannot change the vote after this.",
  ],
  moves: [],
  warning: "If you do not reveal in time, you lose the stake locked in this case. Keep your backup code.",
  confirmLabel: "Cast hidden vote",
  steps: [
    courtStep(config, "Cast hidden vote", "commitVote", [
      BigInt(disputeId),
      voteCommitment(BigInt(disputeId), juror, vote),
    ]),
  ],
  success: "Your vote is sealed. Come back to reveal it when voting ends.",
});

export const revealVotePlan = (config: AppConfig, disputeId: number, vote: SavedVote): TxPlan => ({
  title: "Reveal your vote",
  effects: [
    `Everyone can now see that you voted for the ${sideName(vote)}.`,
    "Jurors in the majority share the case fee. Your stake is unlocked when the case is closed.",
  ],
  moves: [],
  confirmLabel: "Reveal vote",
  steps: [courtStep(config, "Reveal vote", "revealVote", [BigInt(disputeId), VOTE[vote.choice], vote.salt])],
  success: "Your vote counts. Your stake is safe.",
});

export const finalizePlan = (
  config: AppConfig,
  disputeId: number,
  outcome: string,
  amount: string,
): TxPlan => ({
  title: "Close this case",
  effects: [
    outcome,
    "The escrow credits the money to the winner, and the court pays the jurors.",
    "Anyone can do this step. It does not matter who pays the network fee.",
  ],
  moves: [{ amount, from: "the escrow contract", to: "the balances named above" }],
  confirmLabel: "Close case",
  steps: [courtStep(config, "Close case", "finalize", [BigInt(disputeId)])],
  success: "The case is closed and the money is released.",
});

export const retryDrawPlan = (config: AppConfig, disputeId: number): TxPlan => ({
  title: "Ask for a new draw",
  effects: ["The court asks for a new random number to draw three jurors."],
  moves: [],
  confirmLabel: "Request new draw",
  steps: [courtStep(config, "Request new draw", "retryDraw", [BigInt(disputeId)])],
  success: "A new draw is requested.",
});

/** Local chain only: on Sepolia, Chainlink VRF delivers the random number without any help. */
export const drawJurorsPlan = (config: AppConfig, requestId: bigint): TxPlan => ({
  title: "Draw the jurors",
  effects: [
    "On this local chain you play the part of the random number service.",
    "Three staked jurors are drawn. The client and the freelancer are never picked.",
  ],
  moves: [],
  confirmLabel: "Draw jurors",
  steps: [
    {
      label: "Draw jurors",
      address: config.contracts.randomness,
      abi: mockRandomnessAbi,
      functionName: "fulfill",
      args: [requestId],
      // The cost depends on the random number, which is not known when the wallet estimates it.
      gas: 1_500_000n,
    },
  ],
  success: "The jurors are drawn and can vote now.",
});
