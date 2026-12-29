"use client";

import type { JobSummary } from "@trustlance/indexer/types";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate, plural } from "@/lib/format";
import { money, useToken } from "@/lib/hooks";
import { STATUS_INFO } from "@/lib/milestones";
import { Tally, tallySummary } from "./tally";
import { Badge, DemoBadge } from "./ui";

export function JobCard({ job, note }: { job: JobSummary; note?: ReactNode }) {
  const token = useToken(job.token);
  const status = STATUS_INFO[job.status];
  const last = job.milestones.at(-1);
  return (
    <article className="relative rounded-lg border bg-surface p-5 transition-colors hover:border-ink/50 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="text-xl font-bold">
            {/* The link covers the whole card, but screen readers only hear the title. */}
            <Link href={`/jobs/${job.id}`} className="after:absolute after:inset-0 after:rounded-lg">
              {job.title}
            </Link>
          </h3>
          <p className="mt-1 line-clamp-2 text-muted">{job.description}</p>
        </div>
        <p className="font-display text-2xl font-bold tabular-nums">{money(job.total, token)}</p>
      </div>

      <Tally milestones={job.milestones} className="mt-4 h-5" />

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
        <Badge tone={status.tone}>{status.label}</Badge>
        {job.demo && <DemoBadge />}
        <span>{job.category}</span>
        <span>{tallySummary(job.milestones)}</span>
        {job.status === "open" && <span>{plural(job.applicantCount, "applicant")}</span>}
        {last && <span>Last deadline {formatDate(last.deadline)}</span>}
      </div>
      {note && <div className="mt-3 border-t pt-3 font-semibold">{note}</div>}
    </article>
  );
}

export function JobList({ jobs, label }: { jobs: JobSummary[]; label: string }) {
  return (
    <ul aria-label={label} className="space-y-4">
      {jobs.map((job) => (
        <li key={job.id}>
          <JobCard job={job} />
        </li>
      ))}
    </ul>
  );
}
