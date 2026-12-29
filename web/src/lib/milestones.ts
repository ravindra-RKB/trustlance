import type { JobStatus, MilestoneDto, MilestoneState, RulingName } from "@trustlance/indexer/types";

export const STATE_INFO: Record<MilestoneState, { label: string; help: string }> = {
  Funded: { label: "Funded", help: "The money is locked. The freelancer is working on it." },
  Submitted: { label: "In review", help: "The work is delivered and waits for the client." },
  Approved: { label: "Paid", help: "The work was approved and the freelancer was paid." },
  Disputed: { label: "Disputed", help: "Jurors decide who gets the money." },
  Resolved: { label: "Resolved", help: "The money was divided by the court or by agreement." },
  Refunded: { label: "Refunded", help: "The money went back to the client." },
};

export const STATUS_INFO: Record<JobStatus, { label: string; tone: string }> = {
  open: { label: "Open", tone: "accent" },
  invited: { label: "Invitation sent", tone: "funded" },
  active: { label: "In progress", tone: "funded" },
  disputed: { label: "In dispute", tone: "disputed" },
  completed: { label: "Completed", tone: "approved" },
  cancelled: { label: "Cancelled", tone: "refunded" },
};

export const RULING_INFO: Record<RulingName, string> = {
  None: "No decision yet",
  ClientWins: "The jurors sided with the client",
  FreelancerWins: "The jurors sided with the freelancer",
  Split: "The money was split 50/50",
};

export const isOpen = (milestone: MilestoneDto) =>
  milestone.state === "Funded" || milestone.state === "Submitted" || milestone.state === "Disputed";

export const sumAmounts = (milestones: MilestoneDto[]) =>
  milestones.reduce((sum, milestone) => sum + BigInt(milestone.amount), 0n);
