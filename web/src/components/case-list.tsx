"use client";

import type { DisputeSummary } from "@trustlance/indexer/types";
import Link from "next/link";
import { useAccount } from "wagmi";
import { type Stage, STAGE_INFO, stageOf } from "@/lib/disputes";
import { formatDuration, sameAddress } from "@/lib/format";
import { money, useToken } from "@/lib/hooks";
import { RULING_INFO } from "@/lib/milestones";
import { Badge, DemoBadge } from "./ui";

export function CaseCard({
  dispute,
  now,
  drawTimeout,
}: {
  dispute: DisputeSummary;
  now: number;
  drawTimeout: number;
}) {
  const { address: me } = useAccount();
  const token = useToken(dispute.token);
  const stage = stageOf(dispute, now, drawTimeout);
  const mine = dispute.jurors.find((juror) => sameAddress(juror.juror, me));
  const todo =
    mine && stage === "commit" && !mine.committed
      ? "Your vote is needed"
      : mine && stage === "reveal" && mine.committed && !mine.vote
        ? "Reveal your vote, or you lose your stake"
        : null;
  return (
    <article className="relative rounded-lg border bg-surface p-5 transition-colors hover:border-ink/50">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <h3 className="text-lg font-bold">
          <Link href={`/jury/${dispute.id}`} className="after:absolute after:inset-0 after:rounded-lg">
            Case {dispute.id}: {dispute.jobTitle}
          </Link>
        </h3>
        <p className="font-display text-lg font-bold tabular-nums">{money(dispute.amount, token)}</p>
      </div>
      <p className="mt-1 line-clamp-2 text-muted">{dispute.reason}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
        <Badge tone={STAGE_INFO[stage].tone}>{STAGE_INFO[stage].label}</Badge>
        {dispute.demo && <DemoBadge />}
        <span>{stage === "closed" ? RULING_INFO[dispute.ruling] : timeLeft(dispute, stage, now)}</span>
      </div>
      {todo && <p className="mt-3 border-t pt-3 font-semibold">{todo}</p>}
    </article>
  );
}

function timeLeft(dispute: DisputeSummary, stage: Stage, now: number) {
  const end = stage === "commit" ? dispute.commitEndsAt : stage === "reveal" ? dispute.revealEndsAt : null;
  return end ? `${formatDuration(Number(end) - now)} left` : "";
}
