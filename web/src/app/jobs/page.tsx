import type { Metadata } from "next";
import { Suspense } from "react";
import { JobBrowser } from "@/components/job-browser";
import { ButtonLink, Loading, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Find work" };

export default function JobsPage() {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title="Find work">
          <p>The full payment for every job here is already locked in its contract.</p>
        </PageHeader>
        <ButtonLink href="/jobs/new" variant="secondary" className="mb-8">
          Post a job
        </ButtonLink>
      </div>
      <Suspense fallback={<Loading label="Loading jobs" />}>
        <JobBrowser />
      </Suspense>
    </>
  );
}
