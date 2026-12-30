"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  ActivityDto,
  ActivityType,
  JobDetail,
  MilestoneDto,
  MilestoneState,
} from "@trustlance/indexer/types";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { acceptJobPlan, applyPlan, cancelJobPlan, invitePlan, withdrawInvitationPlan } from "@/lib/actions";
import { NotFoundError } from "@/lib/api";
import { formatDateTime, formatDuration, percent, plural, sameAddress } from "@/lib/format";
import { type EscrowState, money, type Token, useChainTime, useEscrow, useToken } from "@/lib/hooks";
import { STATUS_INFO } from "@/lib/milestones";
import { useApi } from "./config-provider";
import { JobTools } from "./job-tools";
import { MilestoneItem } from "./milestone-item";
import { RatingPanel } from "./rating";
import { SettlementPanel } from "./settlement";
import { Tally, tallySummary } from "./tally";
import { TextForm } from "./text-form";
import { TxButton, useTx } from "./tx";
import { Badge, ButtonLink, DemoBadge, Empty, LoadError, Loading, Panel, Person } from "./ui";
import { WithdrawPanel } from "./withdraw";

export type Role = "client" | "freelancer" | "visitor";

const STATES: MilestoneState[] = ["Funded", "Submitted", "Approved", "Disputed", "Resolved", "Refunded"];

/** Texts come from the indexer, state from the contract. If they differ, the contract is right. */
function mergeState(job: JobDetail, chain: EscrowState | null): MilestoneDto[] {
  if (!chain) return job.milestones;
  return job.milestones.map((milestone) => {
    const live = chain.milestones[milestone.position];
    if (!live) return milestone;
    return {
      ...milestone,
      state: STATES[live.state] ?? milestone.state,
      deadline: live.deadline.toString(),
      submittedAt: live.submittedAt ? live.submittedAt.toString() : null,
      reviewEndsAt: live.submittedAt ? (live.submittedAt + BigInt(chain.job.reviewPeriod)).toString() : null,
      disputeId: live.disputeId ? Number(live.disputeId) : milestone.disputeId,
    };
  });
}

export function JobView({ escrow }: { escrow: Address }) {
  const api = useApi();
  const { address: me } = useAccount();
  const now = useChainTime();
  const chain = useEscrow(escrow);
  const {
    data: job,
    error,
    refetch,
  } = useQuery({
    queryKey: ["job", escrow],
    queryFn: () => api.job(escrow),
    refetchInterval: 5_000,
  });
  const token = useToken(job?.token);

  if (error instanceof NotFoundError) {
    return (
      <Empty title="This is not a TrustLance job" action={<ButtonLink href="/jobs">See all jobs</ButtonLink>}>
        No job with this address was created by the platform&apos;s contract. Do not send money to it.
      </Empty>
    );
  }
  if (error && !job) return <LoadError error={error} retry={refetch} />;
  if (!job) return <Loading label="Loading job" />;

  const freelancer = chain ? chain.job.freelancer : job.freelancer;
  const hasFreelancer = Boolean(freelancer && BigInt(freelancer) !== 0n);
  const role: Role = sameAddress(me, job.client)
    ? "client"
    : hasFreelancer && sameAddress(me, freelancer)
      ? "freelancer"
      : "visitor";
  const milestones = mergeState(job, chain);
  const accepted = chain?.job.accepted ?? job.accepted;
  const closed = chain?.job.closed ?? job.closed;
  const status = STATUS_INFO[job.status];

  return (
    <div>
      <header>
        <div className="flex flex-wrap items-center gap-2.5 text-sm text-muted">
          <Badge tone={status.tone}>{status.label}</Badge>
          {job.demo && <DemoBadge />}
          <span>{job.category}</span>
          <span>Job {job.jobNumber}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <h1 className="max-w-3xl text-4xl font-extrabold tracking-tight sm:text-5xl">{job.title}</h1>
          <p className="font-display text-4xl font-bold tabular-nums">{money(job.total, token)}</p>
        </div>
        <Tally milestones={milestones} className="mt-7 h-12" />
        <p className="mt-2 text-sm text-muted">{tallySummary(milestones)}</p>
      </header>

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-8">
          {chain && !accepted && !closed && <HiringPanel job={job} chain={chain} role={role} token={token} />}

          <section aria-labelledby="milestones">
            <h2 id="milestones" className="mb-4 text-2xl font-bold">
              Milestones
            </h2>
            <ol>
              {milestones.map((milestone) => (
                <MilestoneItem
                  key={milestone.position}
                  escrow={escrow}
                  milestone={milestone}
                  token={token}
                  feeBps={job.feeBps}
                  reviewPeriod={job.reviewPeriod}
                  accepted={accepted}
                  role={role}
                  now={now}
                  evidence={job.evidence.filter((item) => item.position === milestone.position)}
                />
              ))}
            </ol>
          </section>

          <Panel title="About this job">
            <p className="whitespace-pre-line">
              {job.description || "The client did not add a description."}
            </p>
            {job.skills.length > 0 && (
              <ul aria-label="Skills" className="mt-4 flex flex-wrap gap-2">
                {job.skills.map((skill) => (
                  <li key={skill} className="rounded bg-sunken px-2.5 py-1 text-sm">
                    {skill}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Activity items={job.activity} token={token} />
        </div>

        <aside aria-label="Job details" className="space-y-6">
          {chain && me && chain.credit > 0n && (
            <WithdrawPanel escrow={escrow} amount={chain.credit} token={token} me={me} />
          )}
          {chain && accepted && !closed && (
            <SettlementPanel
              escrow={escrow}
              offer={chain.offer}
              role={role}
              openAmounts={milestones
                .filter(({ state }) => state === "Funded" || state === "Submitted")
                .map(({ amount }) => BigInt(amount))}
              feeBps={job.feeBps}
              token={token}
            />
          )}
          {job.completed && <RatingPanel job={job} role={role} />}
          <Panel title="Terms">
            <dl className="space-y-3">
              <Term name="Client">
                <Person address={job.client} />
              </Term>
              <Term name="Freelancer">
                {hasFreelancer ? <Person address={freelancer!} /> : "Not chosen yet"}
                {hasFreelancer && !accepted && !closed && " (invited)"}
              </Term>
              <Term name="Still locked">{chain ? money(chain.job.lockedAmount, token) : "loading"}</Term>
              <Term name="Time to review a delivery">{formatDuration(job.reviewPeriod)}</Term>
              <Term name="Platform fee">{percent(job.feeBps)}, paid by the freelancer</Term>
              <Term name="Escrow contract">
                <span className="font-mono text-sm break-all">{escrow}</span>
              </Term>
            </dl>
          </Panel>
          <JobTools job={{ ...job, milestones }} now={now} />
        </aside>
      </div>
    </div>
  );
}

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// --------------------------------------------------------------------- hiring

function HiringPanel({
  job,
  chain,
  role,
  token,
}: {
  job: JobDetail;
  chain: EscrowState;
  role: Role;
  token: Token;
}) {
  const review = useTx();
  const { address: me } = useAccount();
  const invited = BigInt(chain.job.freelancer) !== 0n;

  if (role === "freelancer") {
    return (
      <Panel title="You are invited">
        <p>
          The client chose you for this job. {money(job.total, token)} is already locked, so the money is
          there before you start.
        </p>
        <TxButton className="mt-4" plan={() => acceptJobPlan(job.id, job.reviewPeriod, job.feeBps)}>
          Accept job
        </TxButton>
      </Panel>
    );
  }

  if (role === "client") {
    return (
      <Panel title={invited ? "Waiting for the freelancer" : `Applications (${job.applications.length})`}>
        {invited ? (
          <p>
            <Person address={chain.job.freelancer} /> can accept the job. Until then you can still change your
            mind.
          </p>
        ) : job.applications.length === 0 ? (
          <p className="text-muted">
            Nobody has applied yet. Share the link to this page with people you trust.
          </p>
        ) : (
          <ul className="divide-y">
            {job.applications.map((application) => (
              <li
                key={application.applicant}
                className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <Person address={application.applicant} />
                  <p className="mt-1 break-words whitespace-pre-line">
                    {application.message || "No message."}
                  </p>
                </div>
                <TxButton plan={() => invitePlan(job.id, application.applicant)}>Invite</TxButton>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-3 border-t pt-4">
          {invited && (
            <TxButton variant="secondary" plan={() => withdrawInvitationPlan(job.id)}>
              Withdraw invitation
            </TxButton>
          )}
          <TxButton variant="danger" plan={() => cancelJobPlan(job.id, BigInt(job.total), token)}>
            Cancel job and get refund
          </TxButton>
        </div>
      </Panel>
    );
  }

  if (invited) {
    return (
      <Panel title="A freelancer is invited">
        <p>This job no longer takes applications. It opens again if the client withdraws the invitation.</p>
      </Panel>
    );
  }

  return (
    <Panel title="Apply for this job">
      <p className="mb-4 text-muted">
        {plural(job.applicantCount, "person has", "people have")} applied so far. {money(job.total, token)} is
        locked for whoever gets the job.
      </p>
      {chain.hasApplied ? (
        <p className="font-semibold">You have applied. The client can invite you now.</p>
      ) : (
        <TextForm
          label="Message to the client"
          hint={`Public. Say why you fit and link to similar work.${me ? "" : " You connect your wallet in the next step."}`}
          minLength={10}
          submitLabel="Apply"
          onSubmit={(message) => review(applyPlan(job.id, message))}
        />
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------- activity

function describe({ type, position, detail }: ActivityDto, token: Token): string {
  const name = position === null ? "" : `milestone ${position + 1}`;
  // Functions, because `detail` means something else for each type: a link, a date, an amount or a share.
  const texts: Record<ActivityType, () => string> = {
    JobCreated: () => "created the job and locked the money",
    Applied: () => "applied",
    FreelancerInvited: () => "was invited",
    InvitationWithdrawn: () => "The invitation was withdrawn",
    JobAccepted: () => "accepted the job",
    JobCancelled: () => "The client cancelled the job",
    JobCompleted: () => "The job was completed and counts for both profiles",
    WorkSubmitted: () => `Work was delivered for ${name}`,
    MilestoneApproved: () => `The client approved ${name}`,
    MilestoneClaimed: () => `The freelancer claimed ${name} after the review period`,
    DeadlineExtended: () =>
      `The deadline of ${name} moved to ${detail ? formatDateTime(detail) : "a later date"}`,
    MilestoneRefunded: () => `The money for ${name} went back to the client`,
    DisputeOpened: () => `The client opened a dispute about ${name}`,
    EvidenceSubmitted: () => `added a statement to ${name}`,
    JurorsDrawn: () => `Three jurors were drawn for ${name}`,
    ResolvedByCourt: () => `The jurors decided ${name}`,
    ResolvedByAgreement: () => `Both sides settled ${name}`,
    SettlementProposed: () =>
      `offered to pay the freelancer ${percent(Number(detail ?? 0))} of the open milestones`,
    SettlementAccepted: () => `accepted the offer of ${percent(Number(detail ?? 0))} for the freelancer`,
    Rated: () => `gave ${detail} out of 5 stars`,
    Withdrawn: () => `withdrew ${money(detail ?? "0", token)}`,
  };
  return texts[type]();
}

function Activity({ items, token }: { items: ActivityDto[]; token: Token }) {
  return (
    <Panel title="History">
      <ol className="space-y-3">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap justify-between gap-x-6">
            <span>
              {item.actor && (
                <>
                  <Person address={item.actor} />{" "}
                </>
              )}
              {describe(item, token)}
            </span>
            <time
              dateTime={new Date(Number(item.timestamp) * 1000).toISOString()}
              title={`Transaction ${item.txHash}`}
              className="text-sm text-muted"
            >
              {formatDateTime(item.timestamp)}
            </time>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
