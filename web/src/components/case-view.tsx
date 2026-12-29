"use client";

import { useQuery } from "@tanstack/react-query";
import type { DisputeDetail, JurorVoteDto } from "@trustlance/indexer/types";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { commitVotePlan, drawJurorsPlan, finalizePlan, retryDrawPlan, revealVotePlan } from "@/lib/actions";
import { NotFoundError } from "@/lib/api";
import { expectedOutcome, JURORS, OUTCOME_TEXT, STAGE_INFO, type Stage, stageOf } from "@/lib/disputes";
import { formatDateTime, formatDuration, sameAddress } from "@/lib/format";
import { money, useChainTime, useCourtTerms, useJuror, useToken } from "@/lib/hooks";
import { RULING_INFO } from "@/lib/milestones";
import {
  createSalt,
  decodeVote,
  encodeVote,
  loadVote,
  type SavedVote,
  saveVote,
  type VoteChoice,
} from "@/lib/votes";
import { useApi, useAppConfig } from "./config-provider";
import { Delivery, EvidenceList } from "./delivery";
import { TxButton, useTx } from "./tx";
import {
  Badge,
  Button,
  ButtonLink,
  CopyButton,
  DemoBadge,
  Empty,
  Field,
  LoadError,
  Loading,
  Panel,
  Person,
} from "./ui";

export function CaseView({ id }: { id: string }) {
  const api = useApi();
  const now = useChainTime();
  const terms = useCourtTerms();
  const { address: me } = useAccount();
  const {
    data: dispute,
    error,
    refetch,
  } = useQuery({
    queryKey: ["dispute", id],
    queryFn: () => api.dispute(id),
    refetchInterval: 3_000,
  });
  const token = useToken(dispute?.token);

  if (error instanceof NotFoundError) {
    return (
      <Empty title="This case does not exist" action={<ButtonLink href="/jury">See all cases</ButtonLink>} />
    );
  }
  if (error && !dispute) return <LoadError error={error} retry={refetch} />;
  if (!dispute || !terms || now === null) return <Loading label="Loading case" />;

  const stage = stageOf(dispute, now, terms.drawTimeout);
  const mine = dispute.jurors.find((juror) => sameAddress(juror.juror, me));

  return (
    <div>
      <header>
        <div className="flex flex-wrap items-center gap-2.5 text-sm text-muted">
          <Badge tone={STAGE_INFO[stage].tone}>{STAGE_INFO[stage].label}</Badge>
          {dispute.demo && <DemoBadge />}
          <span>Opened {formatDateTime(dispute.createdAt)}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <h1 className="max-w-3xl text-4xl font-extrabold tracking-tight sm:text-5xl">
            Case {dispute.id}: {dispute.jobTitle}
          </h1>
          <p className="font-display text-4xl font-bold tabular-nums">{money(dispute.amount, token)}</p>
        </div>
        <p className="mt-3 text-lg text-muted">
          About the milestone “{dispute.milestoneTitle}”.{" "}
          <Link href={`/jobs/${dispute.jobId}`} className="prose-link">
            Open the job
          </Link>
        </p>
      </header>

      <Stages stage={stage} />

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8 max-lg:order-2">
          <Panel title="What the client says">
            <p className="break-words whitespace-pre-line">{dispute.reason}</p>
            <p className="mt-1 text-sm text-muted">
              <Person address={dispute.client} />
            </p>
          </Panel>
          <Panel title="The work">
            <h3 className="font-sans font-semibold">What was agreed</h3>
            <p className="mt-1 whitespace-pre-line">
              {dispute.jobDescription || "The job has no description."}
            </p>
            <h3 className="mt-5 font-sans font-semibold">What was delivered</h3>
            {dispute.workLink && <Delivery link={dispute.workLink} hash={dispute.contentHash} />}
            <p className="mt-1 text-sm text-muted">
              by <Person address={dispute.freelancer} />
            </p>
          </Panel>
          <Panel title="Statements">
            {dispute.evidence.length === 0 ? (
              <p className="text-muted">
                Neither side has added a statement. They can do so on the job page.
              </p>
            ) : (
              <EvidenceList items={dispute.evidence} />
            )}
          </Panel>
        </div>
        <div className="space-y-6">
          <NextStep
            dispute={dispute}
            stage={stage}
            mine={mine}
            now={now}
            terms={terms}
            amount={money(dispute.amount, token)}
          />
          {dispute.jurors.length > 0 && <Jurors dispute={dispute} stage={stage} />}
        </div>
      </div>
    </div>
  );
}

function Stages({ stage }: { stage: Stage }) {
  const order: Stage[] = ["drawing", "commit", "reveal", "ready", "closed"];
  const names = ["Draw jurors", "Sealed votes", "Reveal", "Close"];
  const current = order.indexOf(stage);
  return (
    <ol aria-label="Progress of this case" className="mt-8 grid grid-cols-4 gap-1">
      {names.map((name, index) => (
        <li key={name} aria-current={index === current ? "step" : undefined}>
          <span
            aria-hidden="true"
            className={`block h-2.5 ${index < current ? "bg-ink" : index === current ? "bg-accent-strong" : "bg-line"}`}
          />
          <span className={`mt-1.5 block text-sm ${index === current ? "font-bold" : "text-muted"}`}>
            {name}
            {index < current && <span className="sr-only"> (done)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

type StepProps = {
  dispute: DisputeDetail;
  stage: Stage;
  mine: JurorVoteDto | undefined;
  now: number;
  terms: NonNullable<ReturnType<typeof useCourtTerms>>;
  amount: string;
};

function NextStep({ dispute, stage, mine, now, terms, amount }: StepProps) {
  const config = useAppConfig();
  const { address: me } = useAccount();
  const court = useJuror();

  if (stage === "closed") {
    return (
      <Panel title={RULING_INFO[dispute.ruling]}>
        <p>
          {dispute.votesClient} for the client, {dispute.votesFreelancer} for the freelancer. The money is
          credited in the{" "}
          <Link href={`/jobs/${dispute.jobId}`} className="prose-link">
            job&apos;s escrow
          </Link>
          .
        </p>
      </Panel>
    );
  }

  if (stage === "ready") {
    return (
      <Panel title="Ready to close">
        <p>{OUTCOME_TEXT[expectedOutcome(dispute)]}</p>
        <TxButton
          className="mt-4"
          plan={() => finalizePlan(config, dispute.id, OUTCOME_TEXT[expectedOutcome(dispute)], amount)}
        >
          Close case and release money
        </TxButton>
        <p className="mt-3 text-sm text-muted">Anyone can do this.</p>
      </Panel>
    );
  }

  if (stage === "drawing") {
    const left = Number(dispute.createdAt) + terms.drawTimeout - now;
    if (dispute.requestId === null) {
      const enough = (court?.poolSize ?? 0) >= JURORS;
      return (
        <Panel title="Not enough jurors">
          <p>
            The last draw found fewer than three jurors who are free and not part of this job.{" "}
            {enough
              ? "There are more in the pool now, so a new draw can work."
              : "More people have to stake first."}{" "}
            If nothing changes, the money is split in half in {formatDuration(left)}.
          </p>
          <TxButton className="mt-4" disabled={!enough} plan={() => retryDrawPlan(config, dispute.id)}>
            Request a new draw
          </TxButton>
        </Panel>
      );
    }
    return config.randomnessKind === "mock" ? (
      <Panel title="Draw the jurors">
        <p>
          On a public network Chainlink VRF sends the random number by itself. On this local chain you start
          the draw.
        </p>
        <TxButton className="mt-4" plan={() => drawJurorsPlan(config, BigInt(dispute.requestId!))}>
          Draw jurors
        </TxButton>
      </Panel>
    ) : (
      <Panel title="Waiting for the random number">
        <p>
          Chainlink VRF picks the jurors. This normally takes a few minutes. If it fails, the money is split
          in half in {formatDuration(left)}.
        </p>
      </Panel>
    );
  }

  const end = stage === "commit" ? dispute.commitEndsAt : dispute.revealEndsAt;
  const timeLeft = formatDuration(Number(end) - now);
  if (mine && me) {
    if (stage === "commit" && !mine.committed) {
      return <VoteForm dispute={dispute} me={me} revealPeriod={terms.revealPeriod} timeLeft={timeLeft} />;
    }
    if (mine.committed && !mine.vote) {
      return <RevealForm dispute={dispute} me={me} open={stage === "reveal"} timeLeft={timeLeft} />;
    }
    if (mine.vote) {
      return (
        <Panel title="You are done">
          <p>
            Your vote counts. The case can be closed when the other jurors have revealed, or in {timeLeft}.
          </p>
        </Panel>
      );
    }
  }
  return (
    <Panel title={stage === "commit" ? "The jurors are voting" : "The jurors reveal their votes"}>
      <p>
        {stage === "commit"
          ? `Votes stay sealed until all three are in, or until time runs out in ${timeLeft}.`
          : `Jurors who do not reveal within ${timeLeft} lose their stake.`}
      </p>
    </Panel>
  );
}

// ---------------------------------------------------------------------- votes

function VoteForm({
  dispute,
  me,
  revealPeriod,
  timeLeft,
}: {
  dispute: DisputeDetail;
  me: Address;
  revealPeriod: number;
  timeLeft: string;
}) {
  const config = useAppConfig();
  const review = useTx();
  const [choice, setChoice] = useState<VoteChoice | null>(null);
  const [missing, setMissing] = useState(false);

  function submit() {
    if (!choice) return setMissing(true);
    // Reuse a saved code for the same choice, so a retry after an error cannot leave two different codes.
    const saved = loadVote(config.contracts.court, dispute.id, me);
    const vote: SavedVote = saved?.choice === choice ? saved : { choice, salt: createSalt() };
    // Saved before signing: a vote that is on the chain without its code could never be revealed.
    saveVote(config.contracts.court, dispute.id, me, vote);
    review(commitVotePlan(config, dispute.id, me, vote, revealPeriod));
  }

  return (
    <Panel title="Your vote" className="border-2 border-ink">
      <fieldset>
        <legend>Did the work match what was agreed? You have {timeLeft}.</legend>
        <div className="mt-3 space-y-2">
          {(
            [
              ["freelancer", "Yes, pay the freelancer"],
              ["client", "No, refund the client"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-4 py-2 font-semibold ${
                choice === value ? "border-ink ring-1 ring-ink" : ""
              }`}
            >
              <input
                type="radio"
                name="vote"
                className="size-4 accent-ink"
                checked={choice === value}
                onChange={() => {
                  setChoice(value);
                  setMissing(false);
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {missing && (
        <p role="alert" className="mt-2 text-sm font-semibold text-disputed">
          Choose one side first.
        </p>
      )}
      <Button className="mt-4" onClick={submit}>
        Cast hidden vote
      </Button>
      <p className="mt-3 text-sm text-muted">
        Your vote and its secret code are saved in this browser. After voting you can copy a backup.
      </p>
    </Panel>
  );
}

const noSubscription = () => () => {};

function RevealForm({
  dispute,
  me,
  open,
  timeLeft,
}: {
  dispute: DisputeDetail;
  me: Address;
  open: boolean;
  timeLeft: string;
}) {
  const config = useAppConfig();
  const review = useTx();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Read as a string, so that React sees the same value on every render.
  const stored = useSyncExternalStore(
    noSubscription,
    () => {
      const vote = loadVote(config.contracts.court, dispute.id, me);
      return vote ? encodeVote(vote) : "";
    },
    () => "",
  );
  const saved = stored ? decodeVote(stored) : null;

  function reveal() {
    const vote = saved ?? decodeVote(code);
    if (!vote) return setError("This is not a valid backup code. It looks like client:0x… or freelancer:0x…");
    setError(null);
    review(revealVotePlan(config, dispute.id, vote));
  }

  return (
    <Panel
      title={open ? "Reveal your vote" : "Your vote is sealed"}
      className={open ? "border-2 border-ink" : ""}
    >
      <p>
        {open
          ? `You have ${timeLeft}. If you do not reveal, you lose the stake locked in this case.`
          : `Come back when all jurors have voted, or in ${timeLeft}, to reveal it.`}
      </p>
      {saved ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {open && <Button onClick={reveal}>Reveal vote</Button>}
          <CopyButton value={encodeVote(saved)}>Copy backup code</CopyButton>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <Field
            label="Backup code"
            error={error}
            hint="This browser has no saved vote for this case. Paste the code you copied when you voted."
          >
            {(props) => (
              <input
                {...props}
                className="field font-mono text-sm"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
          <Button disabled={!open} onClick={reveal}>
            Reveal vote
          </Button>
        </div>
      )}
    </Panel>
  );
}

function Jurors({ dispute, stage }: { dispute: DisputeDetail; stage: Stage }) {
  const eth = useToken(null);
  const { contracts } = useAppConfig();
  const stake = { address: contracts.stakeToken, symbol: "TLJ", decimals: 18 };
  return (
    <Panel title="Jurors">
      <ul className="space-y-3">
        {dispute.jurors.map((juror) => (
          <li key={juror.juror}>
            <Person address={juror.juror} />
            <span className="block text-sm text-muted">{jurorState(juror, stage)}</span>
            {(BigInt(juror.ethReward) > 0n || BigInt(juror.stakeReward) > 0n) && (
              <span className="block text-sm font-semibold text-approved">
                Earned {money(juror.ethReward, eth)}
                {BigInt(juror.stakeReward) > 0n && ` and ${money(juror.stakeReward, stake)}`}
              </span>
            )}
            {BigInt(juror.slashed) > 0n && (
              <span className="block text-sm font-semibold text-disputed">
                Lost {money(juror.slashed, stake)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function jurorState({ committed, vote }: JurorVoteDto, stage: Stage) {
  if (vote) return `Voted for the ${vote.toLowerCase()}`;
  if (committed) return stage === "closed" ? "Did not reveal" : "Sealed vote is in";
  return stage === "commit" ? "Has not voted yet" : "Did not vote";
}
