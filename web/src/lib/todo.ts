import type { DisputeSummary, JobSummary } from "@trustlance/indexer/types";
import type { Stage } from "./disputes";
import { formatDate, formatDuration, plural, sameAddress } from "./format";

/** The one thing this person should do next for a job, or null when it is someone else's turn. */
export function jobTodo(job: JobSummary, role: "client" | "freelancer", now: number): string | null {
  const active = job.status === "active" || job.status === "disputed";
  if (role === "client") {
    const delivered = job.milestones.filter((milestone) => milestone.state === "Submitted");
    if (delivered.length > 0) {
      const ends = Math.min(...delivered.map((milestone) => Number(milestone.reviewEndsAt)));
      return ends > now
        ? `Review ${plural(delivered.length, "delivery", "deliveries")} within ${formatDuration(ends - now)}`
        : `Review ${plural(delivered.length, "delivery", "deliveries")}. The freelancer can already claim the payment`;
    }
    if (
      active &&
      job.milestones.some((milestone) => milestone.state === "Funded" && Number(milestone.deadline) < now)
    ) {
      return "A deadline passed. Take the money back or give more time";
    }
    if (job.status === "open" && job.applicantCount > 0)
      return `Choose from ${plural(job.applicantCount, "applicant")}`;
    return null;
  }
  if (job.status === "invited") return "You are invited. Accept the job to start";
  if (
    job.milestones.some(
      (milestone) => milestone.state === "Submitted" && Number(milestone.reviewEndsAt) < now,
    )
  ) {
    return "The review period is over. Claim your payment";
  }
  const next = job.milestones.find(
    (milestone) => milestone.state === "Funded" && Number(milestone.deadline) >= now,
  );
  if (active && next) return `Deliver “${next.title}” by ${formatDate(next.deadline)}`;
  return null;
}

/** What a juror has to do in a case, or null. */
export function caseTodo(dispute: DisputeSummary, stage: Stage, me: string | undefined): string | null {
  const mine = dispute.jurors.find((juror) => sameAddress(juror.juror, me));
  if (!mine) return null;
  if (stage === "commit" && !mine.committed) return "Your vote is needed";
  if (stage === "reveal" && mine.committed && !mine.vote) return "Reveal your vote, or you lose your stake";
  return null;
}
