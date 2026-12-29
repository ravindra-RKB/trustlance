import type { Metadata } from "next";
import { ButtonLink, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <PageHeader title="There is nothing at this address">
        <p>
          The link may be old or mistyped. Job pages also stay empty if the job belongs to another network.
        </p>
      </PageHeader>
      <ButtonLink href="/jobs">See all jobs</ButtonLink>
    </>
  );
}
