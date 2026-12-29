import type { Metadata } from "next";
import { ClientDashboard } from "@/components/dashboards";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "My jobs" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="My jobs">
        <p>Jobs you pay for, and what needs a decision from you.</p>
      </PageHeader>
      <ClientDashboard />
    </>
  );
}
