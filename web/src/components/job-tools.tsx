"use client";

import type { JobSummary } from "@trustlance/indexer/types";
import { deadlineCalendar, saveFile } from "@/lib/export";
import { Button, ButtonLink, CopyButton, Panel } from "./ui";

/** Small helpers around a job. None of them needs a wallet or sends anything. */
export function JobTools({ job, now }: { job: JobSummary; now: number | null }) {
  const running = job.status === "active" || job.status === "disputed";
  const calendar =
    running && now !== null ? deadlineCalendar(job, `${window.location.origin}/jobs/${job.id}`, now) : null;
  return (
    <Panel title="Keep track">
      <div className="flex flex-col gap-2.5">
        <CopyButton value={() => `${window.location.origin}/jobs/${job.id}`}>
          Copy link to this job
        </CopyButton>
        {calendar && (
          <Button
            variant="secondary"
            onClick={() => saveFile(`trustlance-job-${job.jobNumber}.ics`, "text/calendar", calendar)}
          >
            Add deadlines to calendar
          </Button>
        )}
        {job.milestones.some((milestone) => milestone.settledAt) && (
          <ButtonLink href={`/jobs/${job.id}/receipt`} variant="secondary">
            Payment statement
          </ButtonLink>
        )}
      </div>
    </Panel>
  );
}
