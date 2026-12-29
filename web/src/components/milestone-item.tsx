"use client";

import type { EvidenceDto, MilestoneDto } from "@trustlance/indexer/types";
import Link from "next/link";
import { type CSSProperties, useState } from "react";
import type { Address } from "viem";
import {
  approvePlan,
  claimPlan,
  evidencePlan,
  extendDeadlinePlan,
  openDisputePlan,
  refundPlan,
} from "@/lib/actions";
import { formatDate, formatDateTime, formatDuration } from "@/lib/format";
import { money, type Token, useCourtTerms, useToken } from "@/lib/hooks";
import { STATE_INFO } from "@/lib/milestones";
import { DeliverForm } from "./deliver-form";
import { Delivery, EvidenceList } from "./delivery";
import type { Role } from "./job-view";
import { toneOf } from "./tally";
import { TextForm } from "./text-form";
import { TxButton, useTx } from "./tx";
import { Badge, Button, Field } from "./ui";

type Props = {
  escrow: Address;
  milestone: MilestoneDto;
  token: Token;
  feeBps: number;
  reviewPeriod: number;
  accepted: boolean;
  role: Role;
  now: number | null;
  evidence: EvidenceDto[];
};

export function MilestoneItem({ evidence, ...props }: Props) {
  const { milestone, token, now, accepted } = props;
  const tone = toneOf(milestone.state);
  const info = STATE_INFO[milestone.state];
  return (
    <li
      style={{ "--tone": `var(--${tone})` } as CSSProperties}
      className="relative pb-8 pl-9 last:pb-0 not-last:before:absolute not-last:before:top-6 not-last:before:bottom-0 not-last:before:left-[0.6875rem] not-last:before:w-0.5 not-last:before:bg-line"
    >
      <span
        aria-hidden="true"
        className="absolute top-1.5 left-0 size-6 bg-(--tone) [clip-path:polygon(0_0,30%_0,50%_30%,70%_0,100%_0,100%_100%,0_100%)]"
      />
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="text-xl font-bold">
          <span className="text-muted">{milestone.position + 1}.</span> {milestone.title}
        </h3>
        <p className="font-display text-xl font-bold tabular-nums">{money(milestone.amount, token)}</p>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <Badge tone={tone}>{info.label}</Badge>
        <span>{timing(milestone, now, accepted)}</span>
      </div>

      {milestone.workLink && <Delivery link={milestone.workLink} hash={milestone.contentHash} />}
      {milestone.state === "Resolved" && milestone.toClient !== null && milestone.toFreelancer !== null && (
        <p className="mt-3">
          {money(milestone.toFreelancer, token)} went to the freelancer and {money(milestone.toClient, token)}{" "}
          to the client.
        </p>
      )}
      {milestone.disputeId !== null && (
        <p className="mt-3">
          <Link href={`/jury/${milestone.disputeId}`} className="prose-link font-semibold">
            Open dispute case {milestone.disputeId}
          </Link>
        </p>
      )}
      {evidence.length > 0 && <EvidenceList items={evidence} />}
      <Actions {...props} />
    </li>
  );
}

function timing(
  { state, deadline, reviewEndsAt }: MilestoneDto,
  now: number | null,
  accepted: boolean,
): string {
  if (state === "Funded") {
    if (now === null) return `Due ${formatDate(deadline)}`;
    const left = Number(deadline) - now;
    if (left < 0) return `Deadline passed on ${formatDateTime(deadline)}`;
    return accepted
      ? `Due ${formatDate(deadline)}, ${formatDuration(left)} left`
      : `Due ${formatDate(deadline)}`;
  }
  if (state === "Submitted" && reviewEndsAt) {
    const left = now === null ? null : Number(reviewEndsAt) - now;
    if (left === null) return `Review ends ${formatDateTime(reviewEndsAt)}`;
    return left < 0 ? "The review period is over" : `${formatDuration(left)} left to review`;
  }
  return STATE_INFO[state].help;
}

type Open = "deliver" | "dispute" | "extend" | "evidence" | null;

function Actions({
  escrow,
  milestone,
  token,
  feeBps,
  reviewPeriod,
  accepted,
  role,
  now,
}: Omit<Props, "evidence">) {
  const review = useTx();
  const court = useCourtTerms();
  const eth = useToken(null);
  const [open, setOpen] = useState<Open>(null);
  if (!accepted || role === "visitor" || now === null) return null;

  const reference = {
    position: milestone.position,
    title: milestone.title,
    amount: BigInt(milestone.amount),
  };
  const expired = now > Number(milestone.deadline);
  const reviewOver = milestone.reviewEndsAt !== null && now > Number(milestone.reviewEndsAt);
  const toggle = (name: Exclude<Open, null>) => ({
    "aria-expanded": open === name,
    onClick: () => setOpen(open === name ? null : name),
  });

  if (milestone.state === "Funded" && role === "freelancer") {
    if (expired) {
      return (
        <Note>
          You missed the deadline. Ask the client to extend it, or make an offer under “Settle together”.
        </Note>
      );
    }
    return (
      <div className="mt-4">
        <Button {...toggle("deliver")}>Deliver work</Button>
        {open === "deliver" && (
          <FormBox>
            <DeliverForm escrow={escrow} milestone={reference} reviewPeriod={reviewPeriod} />
          </FormBox>
        )}
      </div>
    );
  }

  if (milestone.state === "Funded") {
    return (
      <div className="mt-4">
        <div className="flex flex-wrap gap-3">
          {expired && <TxButton plan={() => refundPlan(escrow, reference, token)}>Take money back</TxButton>}
          <Button variant="secondary" {...toggle("extend")}>
            Give more time
          </Button>
        </div>
        {open === "extend" && (
          <FormBox>
            <ExtendForm
              escrow={escrow}
              milestone={reference}
              deadline={Number(milestone.deadline)}
              now={now}
            />
          </FormBox>
        )}
      </div>
    );
  }

  if (milestone.state === "Submitted" && role === "client") {
    return (
      <div className="mt-4">
        <div className="flex flex-wrap gap-3">
          <TxButton plan={() => approvePlan(escrow, reference, token, feeBps)}>
            Approve and pay {money(milestone.amount, token)}
          </TxButton>
          {!reviewOver && (
            <Button variant="danger" {...toggle("dispute")}>
              Open a dispute
            </Button>
          )}
        </div>
        {reviewOver && (
          <Note>
            The review period is over. You can still approve, but the freelancer can claim this payment now.
          </Note>
        )}
        {open === "dispute" && !reviewOver && court && (
          <FormBox>
            <TextForm
              label="What is wrong with the work?"
              hint={`Public. The jurors read this first. Opening a dispute costs ${money(court.arbitrationFee, eth)} for the jurors.`}
              minLength={20}
              submitLabel="Review dispute"
              variant="danger"
              onSubmit={(reason) =>
                review(openDisputePlan(escrow, reference, reason, court.arbitrationFee, eth))
              }
            />
          </FormBox>
        )}
      </div>
    );
  }

  if (milestone.state === "Submitted") {
    return reviewOver ? (
      <div className="mt-4">
        <TxButton plan={() => claimPlan(escrow, reference, token, feeBps)}>
          Claim {money(milestone.amount, token)}
        </TxButton>
      </div>
    ) : (
      <Note>
        The client is reviewing your work. If they do not answer in time, you can claim the payment here.
      </Note>
    );
  }

  if (milestone.state === "Disputed") {
    return (
      <div className="mt-4">
        <Button variant="secondary" {...toggle("evidence")}>
          Add a statement
        </Button>
        {open === "evidence" && (
          <FormBox>
            <TextForm
              label="Your statement for the jurors"
              hint="Public and permanent. Stick to facts and add links to proof."
              minLength={10}
              submitLabel="Publish statement"
              onSubmit={(text) => review(evidencePlan(escrow, milestone.position, text))}
            />
          </FormBox>
        )}
      </div>
    );
  }
  return null;
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 border-l-4 border-line pl-3 text-muted">{children}</p>
);

const FormBox = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-4 rounded-lg border bg-surface p-5">{children}</div>
);

function ExtendForm({
  escrow,
  milestone,
  deadline,
  now,
}: {
  escrow: Address;
  milestone: { position: number; title: string; amount: bigint };
  deadline: number;
  now: number;
}) {
  const review = useTx();
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const next = date ? Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000) : 0;
        if (next <= Math.max(deadline, now))
          setError(`Choose a date after ${formatDate(Math.max(deadline, now))}.`);
        else {
          setError(null);
          review(extendDeadlinePlan(escrow, milestone, next));
        }
      }}
    >
      <Field label="New deadline" error={error}>
        {(props) => (
          <input
            {...props}
            type="date"
            className="field"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
      </Field>
      <Button type="submit" variant="secondary">
        Extend deadline
      </Button>
    </form>
  );
}
