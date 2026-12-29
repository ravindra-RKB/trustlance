import type { Metadata } from "next";
import { JuryDashboard } from "@/components/jury-dashboard";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Jury" };

export default function JuryPage() {
  return (
    <>
      <PageHeader title="Jury">
        <p>
          Jurors stake tokens, get drawn by a random number, and vote in secret. Those in the majority share
          the case fee.
        </p>
      </PageHeader>
      <JuryDashboard />
    </>
  );
}
