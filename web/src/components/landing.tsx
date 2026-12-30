"use client";

import { useQuery } from "@tanstack/react-query";
import type { MilestoneState, VolumeDto } from "@trustlance/indexer/types";
import { type CSSProperties, useState } from "react";
import { percent } from "@/lib/format";
import { money, useCourtTerms, useFactoryTerms, useToken, useTokens } from "@/lib/hooks";
import { STATE_INFO } from "@/lib/milestones";
import { useApi } from "./config-provider";
import { JobList } from "./job-card";
import { Tally, tallyWidths, toneOf } from "./tally";
import { ButtonLink, LoadError, Loading } from "./ui";

const AMOUNTS = ["300", "500", "400"];
const SCENES: {
  name: string;
  states: MilestoneState[];
  text: string;
  locked: number;
  paid: number;
  back: number;
}[] = [
  {
    name: "Fund",
    states: ["Funded", "Funded", "Funded"],
    text: "The client locks all three payments in a contract made for this one job. Once a freelancer accepts, only the rules in that contract can move the money.",
    locked: 1200,
    paid: 0,
    back: 0,
  },
  {
    name: "Deliver",
    states: ["Submitted", "Funded", "Funded"],
    text: "The freelancer hands in the first part. The client now has a fixed time to look at it.",
    locked: 1200,
    paid: 0,
    back: 0,
  },
  {
    name: "Get paid",
    states: ["Approved", "Funded", "Funded"],
    text: "The client approves and the first payment is released. If the client goes silent, the freelancer can claim it.",
    locked: 900,
    paid: 300,
    back: 0,
  },
  {
    name: "Disagree",
    states: ["Approved", "Disputed", "Funded"],
    text: "The second part is not what they agreed. Three randomly drawn jurors read both sides and vote in secret.",
    locked: 900,
    paid: 300,
    back: 0,
  },
  {
    name: "Finish",
    states: ["Approved", "Refunded", "Approved"],
    text: "The jurors side with the client, so that part is refunded. The last part is approved and paid. The job is done.",
    locked: 0,
    paid: 700,
    back: 500,
  },
];

export function Landing() {
  return (
    <div className="space-y-24">
      <Hero />
      <LiveNumbers />
      <OpenJobs />
      <Promises />
    </div>
  );
}

function Hero() {
  const [index, setIndex] = useState(0);
  const scene = SCENES[index]!;
  const milestones = AMOUNTS.map((amount, i) => ({
    amount: `${amount}000000000000000000`,
    state: scene.states[i]!,
  }));
  const widths = tallyWidths(milestones);
  return (
    <section aria-labelledby="headline">
      <h1
        id="headline"
        className="max-w-4xl text-5xl leading-[1.02] font-extrabold tracking-tight sm:text-7xl"
      >
        The money is there before the work starts.
      </h1>
      <p className="mt-6 max-w-2xl text-xl text-muted">
        TrustLance locks a freelance payment in a smart contract and releases it milestone by milestone. If
        you disagree, jurors with something at stake decide.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/jobs/new">Post a job</ButtonLink>
        <ButtonLink href="/jobs?status=open" variant="secondary">
          Find work
        </ButtonLink>
      </div>

      <div className="mt-16">
        <ol className="mb-2 flex gap-[3px]">
          {milestones.map((milestone, i) => (
            <li key={i} style={{ flex: widths[i] }} className="min-w-0">
              <span className="block font-display text-2xl font-bold tabular-nums sm:text-3xl">
                {AMOUNTS[i]}
              </span>
              <span className="text-sm sm:text-base" style={{ color: `var(--${toneOf(milestone.state)})` }}>
                {STATE_INFO[milestone.state].label}
              </span>
            </li>
          ))}
        </ol>
        <div style={{ "--notch": "14px" } as CSSProperties}>
          <Tally milestones={milestones} className="h-16 sm:h-24" />
        </div>
        <div className="mt-5 grid gap-x-12 gap-y-6 md:grid-cols-[1fr_auto]">
          <div>
            <h2 className="font-sans text-sm font-semibold text-muted">
              Example: a job for 1,200 mUSD in three milestones
            </h2>
            <div role="group" aria-label="Steps of the example job" className="mt-3 flex flex-wrap gap-1.5">
              {SCENES.map((item, i) => (
                <button
                  key={item.name}
                  type="button"
                  aria-pressed={i === index}
                  onClick={() => setIndex(i)}
                  className={`min-h-11 rounded-md px-4 font-semibold ${
                    i === index ? "bg-ink text-canvas" : "border hover:bg-sunken"
                  }`}
                >
                  {item.name}
                </button>
              ))}
            </div>
            <p aria-live="polite" className="mt-4 min-h-[5.25rem] max-w-xl text-lg sm:min-h-14">
              {scene.text}
            </p>
          </div>
          <dl className="min-w-56 space-y-1.5 md:text-right">
            {(
              [
                ["Locked", scene.locked],
                ["Released to the freelancer", scene.paid],
                ["Returned to the client", scene.back],
              ] as const
            ).map(([name, value]) => (
              <div key={name} className="flex items-baseline justify-between gap-6">
                <dt className="text-muted">{name}</dt>
                <dd className="font-display text-xl font-bold tabular-nums">
                  {value.toLocaleString("en-US")}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/** Real totals of this deployment. On a chain without jobs nothing is shown instead of a row of zeros. */
function LiveNumbers() {
  const api = useApi();
  const { data } = useQuery({ queryKey: ["stats"], queryFn: () => api.stats(), refetchInterval: 10_000 });
  if (!data || data.jobs === 0) return null;
  const decided = data.rulings.clientWins + data.rulings.freelancerWins + data.rulings.split;
  const counts = [
    [data.jobs, data.jobs === 1 ? "job funded" : "jobs funded"],
    [data.milestonesPaid, data.milestonesPaid === 1 ? "milestone paid" : "milestones paid"],
    [data.jurors, data.jurors === 1 ? "juror in the pool" : "jurors in the pool"],
    [decided, decided === 1 ? "dispute decided" : "disputes decided"],
  ] as const;
  return (
    <section aria-labelledby="live" className="rounded-lg bg-[#1b1430] p-6 text-[#f1eef8] sm:p-10">
      <h2 id="live" className="text-3xl font-bold">
        Do not trust us. Check.
      </h2>
      <div className="mt-6 grid gap-x-12 gap-y-8 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="flex flex-wrap gap-x-12 gap-y-6">
          <LockedNow volumes={data.volumes} />
          <dl className="grid grid-cols-2 gap-x-10 gap-y-3 sm:grid-cols-4">
            {counts.map(([value, name]) => (
              <div key={name} className="flex flex-col-reverse justify-end">
                <dt className="text-sm text-[#aba3c1]">{name}</dt>
                <dd className="font-display text-3xl font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <ButtonLink href="/proof">See the proof of funds</ButtonLink>
      </div>
    </section>
  );
}

function LockedNow({ volumes }: { volumes: VolumeDto[] }) {
  const { tokenOf, ready } = useTokens(volumes.map(({ token }) => token));
  if (!ready) return null;
  return (
    <div>
      <p className="font-display text-3xl font-bold text-accent tabular-nums">
        {volumes.map((volume) => money(volume.locked, tokenOf(volume.token))).join(" + ")}
      </p>
      <p className="text-sm text-[#aba3c1]">locked in contracts right now</p>
    </div>
  );
}

function OpenJobs() {
  const api = useApi();
  const { data, error, refetch } = useQuery({
    queryKey: ["jobs", "landing"],
    queryFn: () => api.jobs({ status: "open", limit: 3 }),
    refetchInterval: 15_000,
  });
  return (
    <section aria-labelledby="open-jobs">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="open-jobs" className="text-3xl font-bold">
          Open jobs, already funded
        </h2>
        <ButtonLink href="/jobs" variant="quiet">
          See all jobs
        </ButtonLink>
      </div>
      {error && !data ? (
        <LoadError error={error} retry={refetch} />
      ) : !data ? (
        <Loading label="Loading open jobs" />
      ) : data.items.length === 0 ? (
        <p className="text-muted">There is no open job right now.</p>
      ) : (
        <JobList jobs={data.items} label="Open jobs" />
      )}
    </section>
  );
}

/** Numbers come from the contracts, so this section cannot promise something the code does not do. */
function Promises() {
  const court = useCourtTerms();
  const factory = useFactoryTerms();
  const eth = useToken(null);
  const items = [
    {
      title: "We cannot touch your money",
      text: "No platform account can move, freeze or redirect money in a running job. We can only stop new jobs from being created.",
    },
    {
      title: factory ? `The fee is ${percent(factory.feeBps)}` : "One small fee",
      text: "Only the freelancer's earnings are charged, never a refund. The contract makes more than 5% impossible, and a job keeps the rate it started with.",
    },
    {
      title: "Votes stay sealed until the end",
      text: "Jurors commit to a hidden vote first and reveal it later, so nobody can copy anyone. A juror who does not reveal loses the stake.",
    },
    {
      title: "No outcome leaves money stuck",
      text: `A tie, silent jurors or a failed draw all end in a 50/50 split.${court ? ` Opening a dispute costs the client ${money(court.arbitrationFee, eth)}, which goes to the jurors.` : ""}`,
    },
  ];
  return (
    <section aria-labelledby="promises">
      <h2 id="promises" className="mb-6 text-3xl font-bold">
        What the contracts guarantee
      </h2>
      <dl className="grid gap-x-12 border-t md:grid-cols-2">
        {items.map((item) => (
          <div key={item.title} className="border-b py-6">
            <dt className="font-display text-xl font-bold">{item.title}</dt>
            <dd className="mt-1.5 text-muted">{item.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
