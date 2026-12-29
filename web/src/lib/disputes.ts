import type { DisputeSummary } from "@trustlance/indexer/types";

export const JURORS = 3;
const MIN_REVEALS = 2;

export type Stage = "drawing" | "commit" | "reveal" | "ready" | "closed";

/** The step a case is in. Mirrors DisputeCourt._isFinalizable and the checks in commitVote and revealVote. */
export function stageOf(dispute: DisputeSummary, now: number, drawTimeout: number): Stage {
  if (dispute.phase === "Resolved") return "closed";
  if (dispute.phase === "Drawing") {
    return now >= Number(dispute.createdAt) + drawTimeout ? "ready" : "drawing";
  }
  if (now < Number(dispute.commitEndsAt)) return "commit";
  const committed = dispute.jurors.filter((juror) => juror.committed).length;
  const revealed = dispute.votesClient + dispute.votesFreelancer;
  return revealed === committed || now >= Number(dispute.revealEndsAt) ? "ready" : "reveal";
}

export const STAGE_INFO: Record<Stage, { label: string; tone: string }> = {
  drawing: { label: "Drawing jurors", tone: "resolved" },
  commit: { label: "Voting", tone: "funded" },
  reveal: { label: "Revealing votes", tone: "submitted" },
  ready: { label: "Ready to close", tone: "accent" },
  closed: { label: "Closed", tone: "refunded" },
};

/** Mirrors the ruling logic in DisputeCourt.finalize. */
export function expectedOutcome({ votesClient, votesFreelancer }: DisputeSummary) {
  if (votesClient + votesFreelancer < MIN_REVEALS || votesClient === votesFreelancer) return "split" as const;
  return votesClient > votesFreelancer ? ("client" as const) : ("freelancer" as const);
}

export const OUTCOME_TEXT = {
  client: "The client wins: the full milestone amount goes back to them.",
  freelancer: "The freelancer wins and is paid for the milestone, minus the platform fee.",
  split: "There is no clear majority, so the money is split in half between both sides.",
};
