import type { Metadata } from "next";
import { JobWizard } from "@/components/job-wizard";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Post a job" };

export default function NewJobPage() {
  return (
    <>
      <PageHeader title="Post a job">
        <p>
          Describe the work, split the payment into milestones, and lock the money. Nothing is sent before
          step 4.
        </p>
      </PageHeader>
      <JobWizard />
    </>
  );
}
