"use client";

import type { MilestoneDto } from "@trustlance/indexer/types";
import { useQuery } from "@tanstack/react-query";
import { type Address, formatUnits } from "viem";
import { NotFoundError } from "@/lib/api";
import { LOCAL_CHAIN_ID } from "@/lib/config";
import { formatDate, formatDateTime, percent } from "@/lib/format";
import { useTokens } from "@/lib/hooks";
import { STATE_INFO, STATUS_INFO } from "@/lib/milestones";
import { useApi, useAppConfig } from "./config-provider";
import { LogoMark } from "./logo";
import { Button, ButtonLink, Empty, LoadError, Loading } from "./ui";

type Settled = MilestoneDto & { toClient: string; toFreelancer: string; settledAt: string };
const isSettled = (milestone: MilestoneDto): milestone is Settled => milestone.settledAt !== null;

/** A statement of all payments of one job, made for printing. Amounts are exact and never rounded. */
export function ReceiptView({ escrow }: { escrow: Address }) {
  const api = useApi();
  const { chainId } = useAppConfig();
  const {
    data: job,
    error,
    refetch,
  } = useQuery({
    queryKey: ["job", escrow],
    queryFn: () => api.job(escrow),
    refetchInterval: 10_000,
  });
  const { tokenOf, ready } = useTokens([job?.token]);

  if (error instanceof NotFoundError) {
    return (
      <Empty title="This is not a TrustLance job" action={<ButtonLink href="/jobs">See all jobs</ButtonLink>}>
        No job with this address was created by the platform&apos;s contract.
      </Empty>
    );
  }
  if (error && !job) return <LoadError error={error} retry={refetch} />;
  if (!job || !ready) return <Loading label="Loading the statement" />;

  const back = (
    <ButtonLink href={`/jobs/${escrow}`} variant="secondary">
      Back to the job
    </ButtonLink>
  );
  const settled = job.milestones.filter(isSettled);
  if (settled.length === 0) {
    return (
      <Empty title="No payment has been released yet" action={back}>
        The statement lists every milestone that is paid, refunded or decided by the jurors.
      </Empty>
    );
  }

  const token = tokenOf(job.token);
  const exact = (value: bigint) => formatUnits(value, token.decimals);
  const sum = (pick: (milestone: Settled) => bigint) =>
    exact(settled.reduce((total, milestone) => total + pick(milestone), 0n));
  const feeOf = (milestone: Settled) =>
    BigInt(milestone.amount) - BigInt(milestone.toClient) - BigInt(milestone.toFreelancer);
  const open = job.milestones.length - settled.length;

  return (
    <article className="mx-auto max-w-4xl">
      <div className="mb-8 flex flex-wrap justify-between gap-3 print:hidden">
        {back}
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
      </div>

      <div className="rounded-lg border bg-surface p-6 sm:p-10 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b pb-6">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Payment statement</h1>
            <p className="mt-1 text-lg">{job.title}</p>
          </div>
          <p className="flex items-center gap-2 font-display text-lg font-extrabold">
            <LogoMark className="h-6 w-auto" />
            TrustLance
          </p>
        </header>

        <dl className="mt-6 grid gap-x-10 gap-y-4 text-sm sm:grid-cols-2">
          <Fact name="Paid by (client)" mono>
            {job.client}
          </Fact>
          <Fact name="Work by (freelancer)" mono>
            {job.freelancer ?? "Nobody accepted the job"}
          </Fact>
          <Fact name="Escrow contract" mono>
            {job.id}
          </Fact>
          <Fact name="Job">
            Number {job.jobNumber}, posted {formatDate(job.createdAt)},{" "}
            {STATUS_INFO[job.status].label.toLowerCase()}
          </Fact>
          <Fact name="Network">
            {chainId === LOCAL_CHAIN_ID ? "Local test chain" : "Test network"}, chain ID {chainId}
          </Fact>
          <Fact name="Platform fee">{percent(job.feeBps)} of the freelancer&apos;s part</Fact>
        </dl>

        <div className="mt-8 overflow-x-auto" tabIndex={0} role="region" aria-label="Payments">
          <table className="w-full min-w-[36rem] text-left">
            <thead className="border-b-2 border-ink text-sm">
              <tr>
                <th scope="col" className="py-2 pr-3">
                  Milestone
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Amount
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Fee
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  To freelancer
                </th>
                <th scope="col" className="py-2 pl-3 text-right">
                  To client
                </th>
              </tr>
            </thead>
            <tbody>
              {settled.map((milestone) => (
                <tr key={milestone.position} className="break-inside-avoid border-b align-top">
                  <th scope="row" className="py-3 pr-3 font-normal">
                    <span className="font-semibold">
                      {milestone.position + 1}. {milestone.title}
                    </span>
                    <span className="block text-sm text-muted">
                      {STATE_INFO[milestone.state].label}, {formatDateTime(milestone.settledAt)}
                    </span>
                    <span className="block font-mono text-[0.68rem] break-all text-muted">
                      Transaction {milestone.settledTx}
                    </span>
                  </th>
                  <Amount>{exact(BigInt(milestone.amount))}</Amount>
                  <Amount>{exact(feeOf(milestone))}</Amount>
                  <Amount>{exact(BigInt(milestone.toFreelancer))}</Amount>
                  <Amount last>{exact(BigInt(milestone.toClient))}</Amount>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="text-lg font-bold">
                <th scope="row" className="py-3 pr-3">
                  Total in {token.symbol}
                </th>
                <Amount>{sum((milestone) => BigInt(milestone.amount))}</Amount>
                <Amount>{sum(feeOf)}</Amount>
                <Amount>{sum((milestone) => BigInt(milestone.toFreelancer))}</Amount>
                <Amount last>{sum((milestone) => BigInt(milestone.toClient))}</Amount>
              </tr>
            </tfoot>
          </table>
        </div>

        <footer className="mt-6 space-y-2 text-sm text-muted">
          {open > 0 && (
            <p>
              {open === 1 ? "One milestone is" : `${open} milestones are`} still open and not part of this
              statement.
            </p>
          )}
          <p>
            Anyone can check these payments: look up the transactions, or read the events of the escrow
            contract. This is a record from a test network. The money has no real value, and this is not a tax
            invoice.
          </p>
        </footer>
      </div>
    </article>
  );
}

function Fact({ name, mono, children }: { name: string; mono?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{name}</dt>
      <dd className={mono ? "font-mono text-xs break-all" : ""}>{children}</dd>
    </div>
  );
}

function Amount({ last, children }: { last?: boolean; children: React.ReactNode }) {
  return <td className={`py-3 text-right tabular-nums ${last ? "pl-3" : "px-3"}`}>{children}</td>;
}
