import {
  disputeCourtAbi,
  escrowAbi,
  escrowFactoryAbi,
  mockRandomnessAbi,
  reputationAbi,
  testTokenAbi,
} from "@trustlance/contracts/abi";
import {
  type Abi,
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";

/** Errors of every contract. A call to one contract can fail inside another, so each call decodes them all. */
export const ALL_ERRORS: Abi = [
  ...escrowAbi,
  ...escrowFactoryAbi,
  ...disputeCourtAbi,
  ...reputationAbi,
  ...testTokenAbi,
  ...mockRandomnessAbi,
].filter((item) => item.type === "error");

const MESSAGES: Record<string, string> = {
  // Escrow
  OnlyClient: "Only the client of this job can do this.",
  OnlyFreelancer: "Only the freelancer invited to this job can do this.",
  OnlyParty: "Only the client or the freelancer of this job can do this.",
  OnlyCourt: "Only the dispute court can do this.",
  OnlyFactory: "This contract can only be set up by the platform's factory.",
  AlreadyAccepted: "The job has already been accepted.",
  NotAccepted: "The freelancer has not accepted this job yet.",
  AlreadyClosed: "This job is already closed.",
  AlreadyApplied: "You have already applied to this job.",
  NotOpenToApplications: "This job is no longer open to applications.",
  InvalidFreelancer: "You cannot hire yourself for your own job.",
  InvalidMilestone: "This milestone does not exist.",
  WrongState: "This milestone has changed in the meantime. Reload the page to see its current state.",
  DeadlinePassed: "The deadline has passed.",
  DeadlineNotPassed: "The deadline has not passed yet.",
  InvalidDeadline: "Deadlines must be in the future and in order.",
  ReviewPeriodOver: "The review period is over, so this milestone can no longer be disputed.",
  ReviewPeriodActive: "The client can still review this milestone. Wait until the review period ends.",
  EmptyWork: "Add a link to your work.",
  TextTooLong: "This text is too long. Shorten it and try again.",
  InvalidBps: "The share must be between 0% and 100%.",
  StaleSettlement: "The offer or a milestone changed. Look at the current offer before accepting.",
  OwnSettlement: "The other side has to accept your offer.",
  NothingToSettle: "There is no open milestone left to settle.",
  NothingToWithdraw: "There is nothing to withdraw.",
  InvalidRecipient: "Money cannot be sent to this address.",
  EthTransferFailed: "The receiving address refused the ETH. Choose another address.",
  // Factory
  FeeTooHigh: "The platform fee changed. Reload the page to see the current fee.",
  TokenNotAllowed: "This token is not accepted by the platform.",
  UnsupportedToken: "This token takes a cut of each transfer and cannot be used for escrow.",
  InvalidMilestones: "Add between 1 and 20 milestones, each with an amount above zero.",
  InvalidReviewPeriod: "The review period must be between 1 and 30 days.",
  InvalidMetadata: "The job description is empty or too long.",
  WrongEthAmount: "The ETH amount does not match the job total.",
  EnforcedPause: "New jobs are paused right now. Existing jobs are not affected.",
  // Court
  OnlyEscrow: "Only a job created on this platform can do this.",
  WrongArbitrationFee: "The arbitration fee does not match. Reload the page and try again.",
  StakeTooLow: "The stake is below the minimum needed to serve as a juror.",
  StakeLocked: "Part of this stake is locked in an open case.",
  DrawPending: "Jurors are being drawn right now. Try again in a few minutes.",
  WrongPhase: "This step is not possible in the current phase of the case.",
  NotReady: "The vote is not over yet.",
  NotEnoughJurors: "There are not enough jurors yet.",
  NotJuror: "You were not drawn as a juror for this case.",
  AlreadyCommitted: "You have already voted in this case.",
  AlreadyRevealed: "You have already revealed your vote.",
  CommitmentMismatch: "The vote or the secret code does not match what you committed.",
  UnknownRequest: "The jurors have already been drawn. Reload the page.",
  // Reputation
  JobNotCompleted: "Only completed jobs can be rated.",
  NotJobParty: "Only the two parties of a job can rate it.",
  AlreadyRated: "You have already rated this job.",
  InvalidStars: "Choose between 1 and 5 stars.",
  CommentTooLong: "The comment is too long.",
  // Tokens
  SafeERC20FailedOperation: "The token transfer failed.",
  ERC20InsufficientBalance: "You do not have enough of this token.",
  ERC20InsufficientAllowance: "The token approval is missing or too low. Start again to approve the amount.",
};

/** Turns any wallet, network or contract error into a sentence a person can act on. */
export function readableError(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) {
      return "You cancelled the request in your wallet. Nothing was sent.";
    }
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      const name = reverted.data?.errorName;
      if (name && MESSAGES[name]) return MESSAGES[name];
      if (name) return `The contract rejected this: ${name}.`;
      return "The contract rejected this transaction without giving a reason.";
    }
    if (error.walk((e) => e instanceof InsufficientFundsError) || /insufficient funds/i.test(error.message)) {
      return "Your wallet does not have enough ETH for the amount plus the network fee.";
    }
    if (/fetch failed|HTTP request failed|timed out/i.test(error.message)) {
      return "The network did not respond. Check your connection and try again.";
    }
    return error.shortMessage;
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
