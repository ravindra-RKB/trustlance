import type { Metadata } from "next";
import { FreelancerDashboard } from "@/components/dashboards";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "My work" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="My work">
        <p>Jobs you work on, invitations, and money that is ready for you.</p>
      </PageHeader>
      <FreelancerDashboard />
    </>
  );
}
