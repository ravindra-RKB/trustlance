"use client";

import { useQuery } from "@tanstack/react-query";
import type { JobSummary } from "@trustlance/indexer/types";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { withdrawPlan } from "@/lib/actions";
import { paymentRows, saveFile, toCsv } from "@/lib/export";
import { money, useChainTime, useCredits, useToken, useTokens } from "@/lib/hooks";
import { jobTodo } from "@/lib/todo";
import { useApi } from "./config-provider";
import { ConnectPrompt } from "./connect-prompt";
import { JobCard } from "./job-card";
import { TxButton } from "./tx";
import { Button, ButtonLink, Empty, LoadError, Loading, Panel } from "./ui";

export function ClientDashboard() {
  const { address: me } = useAccount();
  if (!me) {
    return (
      <ConnectPrompt title="Connect to see your jobs" demo="Demo: Client">
        Your jobs are linked to your wallet address.
      </ConnectPrompt>
    );
  }
  return <Dashboard me={me} role="client" />;
}

export function FreelancerDashboard() {
  const { address: me } = useAccount();
  if (!me) {
    return (
      <ConnectPrompt title="Connect to see your work" demo="Demo: Freelancer">
        Your work is linked to your wallet address.
      </ConnectPrompt>
    );
  }
  return <Dashboard me={me} role="freelancer" />;
}

function Dashboard({ me, role }: { me: Address; role: "client" | "freelancer" }) {
  const api = useApi();
  const now = useChainTime();
  const jobs = useQuery({
    queryKey: ["jobs", role, me],
    queryFn: () => api.jobs({ [role]: me, limit: 100 }),
    refetchInterval: 5_000,
  });
  const applications = useQuery({
    queryKey: ["applications", me],
    queryFn: () => api.applications(me),
    enabled: role === "freelancer",
    refetchInterval: 10_000,
  });
  const items = jobs.data?.items ?? [];
  const credits = useCredits(items.map((job) => job.id));

  if (jobs.error && !jobs.data) return <LoadError error={jobs.error} retry={jobs.refetch} />;
  if (!jobs.data || now === null) return <Loading label="Loading your jobs" />;

  const withMoney = items.filter((job) => (credits.get(job.id) ?? 0n) > 0n);
  const ended = (job: JobSummary) => job.status === "completed" || job.status === "cancelled";
  const entries = items.map((job) => ({ job, note: ended(job) ? null : jobTodo(job, role, now) }));
  const waiting = entries.filter(({ note }) => note);
  const running = entries.filter(({ job, note }) => !note && !ended(job));
  const done = entries.filter(({ job }) => ended(job));
  const applied = (applications.data?.items ?? []).filter(
    (job) => job.status === "open" && !items.some((item) => item.id === job.id),
  );

  return (
    <div className="space-y-12">
      {withMoney.length > 0 && (
        <Panel title="Ready to withdraw" className="border-2 border-ink">
          <ul className="divide-y">
            {withMoney.map((job) => (
              <CreditRow key={job.id} job={job} amount={credits.get(job.id)!} me={me} />
            ))}
          </ul>
        </Panel>
      )}

      {items.length === 0 && applied.length === 0 ? (
        role === "client" ? (
          <Empty
            title="You have not posted a job yet"
            action={<ButtonLink href="/jobs/new">Post a job</ButtonLink>}
          >
            Describe the work and lock the payment. Freelancers can then apply.
          </Empty>
        ) : (
          <Empty
            title="You have no work yet"
            action={<ButtonLink href="/jobs?status=open">See open jobs</ButtonLink>}
          >
            Apply for an open job, or share your address so a client can invite you.
          </Empty>
        )
      ) : (
        <>
          <Section title="Your turn" empty="Nothing needs you right now." entries={waiting} />
          {running.length > 0 && (
            <Section title={role === "client" ? "Running" : "Waiting for others"} entries={running} />
          )}
          {applied.length > 0 && (
            <Section title="Applied" entries={applied.map((job) => ({ job, note: null }))} />
          )}
          {done.length > 0 && <Section title="Finished" entries={done} />}
          <PaymentsExport jobs={items} role={role} />
        </>
      )}
    </div>
  );
}

function Section({
  title,
  entries,
  empty,
}: {
  title: string;
  entries: { job: JobSummary; note: ReactNode }[];
  empty?: string;
}) {
  return (
    <section>
      <h2 className="mb-4 text-2xl font-bold">{title}</h2>
      {entries.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <ul className="space-y-4">
          {entries.map(({ job, note }) => (
            <li key={job.id}>
              <JobCard job={job} note={note} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every released payment as a table for a spreadsheet or an accountant. */
function PaymentsExport({ jobs, role }: { jobs: JobSummary[]; role: "client" | "freelancer" }) {
  const { tokenOf, ready } = useTokens(jobs.map((job) => job.token));
  const rows = paymentRows(jobs, tokenOf);
  if (rows.length < 2) return null;
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
      <div>
        <h2 className="text-xl font-bold">Payment records</h2>
        <p className="text-muted">
          A table with every finished milestone: amounts, fees, dates and transactions.
        </p>
      </div>
      <Button
        variant="secondary"
        disabled={!ready}
        onClick={() => saveFile(`trustlance-${role}-payments.csv`, "text/csv;charset=utf-8", toCsv(rows))}
      >
        Download as CSV
      </Button>
    </section>
  );
}

function CreditRow({ job, amount, me }: { job: JobSummary; amount: bigint; me: Address }) {
  const token = useToken(job.token);
  return (
    <li className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <span>
        <span className="block font-display text-2xl font-bold tabular-nums">{money(amount, token)}</span>
        from{" "}
        <Link href={`/jobs/${job.id}`} className="prose-link">
          {job.title}
        </Link>
      </span>
      <TxButton plan={() => withdrawPlan(job.id, amount, token, me, me)}>
        Withdraw<span className="sr-only"> from {job.title}</span>
      </TxButton>
    </li>
  );
}
