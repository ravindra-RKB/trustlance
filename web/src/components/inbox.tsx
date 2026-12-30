"use client";

import { disputeCourtAbi } from "@trustlance/contracts/abi";
import type { JobSummary } from "@trustlance/indexer/types";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useRef } from "react";
import { type Address, zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { stageOf } from "@/lib/disputes";
import { money, useChainTime, useCourtTerms, useCredits, useToken } from "@/lib/hooks";
import { plural } from "@/lib/format";
import { caseTodo, jobTodo } from "@/lib/todo";
import { useApi, useAppConfig } from "./config-provider";

type Entry = { key: string; href: string; title: string; note: string };

/** Everything that waits for the connected person, whichever role they have in it. */
function useInbox(me: Address | undefined) {
  const api = useApi();
  const { contracts } = useAppConfig();
  const now = useChainTime();
  const terms = useCourtTerms();
  const common = { enabled: Boolean(me), refetchInterval: 5_000 } as const;
  // Same keys as the dashboards, so an open dashboard and the bell share one request.
  const posted = useQuery({
    queryKey: ["jobs", "client", me],
    queryFn: () => api.jobs({ client: me, limit: 100 }),
    ...common,
  });
  const work = useQuery({
    queryKey: ["jobs", "freelancer", me],
    queryFn: () => api.jobs({ freelancer: me, limit: 100 }),
    ...common,
  });
  const cases = useQuery({
    queryKey: ["disputes", me],
    queryFn: () => api.disputes(me),
    ...common,
  });

  const jobs = [...(posted.data?.items ?? []), ...(work.data?.items ?? [])];
  // Only a finished milestone can leave a balance behind, so the other contracts are not asked.
  const paid = jobs.filter((job) => job.milestones.some((milestone) => milestone.settledAt));
  const credits = useCredits(paid.map((job) => job.id));
  const { data: fees = 0n } = useReadContract({
    address: contracts.court,
    abi: disputeCourtAbi,
    functionName: "ethCredits",
    args: [me ?? zeroAddress],
    query: { ...common, enabled: Boolean(me && cases.data?.items.length) },
  });

  const entries: Entry[] = [];
  if (now !== null && terms) {
    for (const dispute of cases.data?.items ?? []) {
      const note = caseTodo(dispute, stageOf(dispute, now, terms.drawTimeout), me);
      if (note)
        entries.push({
          key: `case-${dispute.id}`,
          href: `/jury/${dispute.id}`,
          title: `Case ${dispute.id}: ${dispute.jobTitle}`,
          note,
        });
    }
    for (const [role, items] of [
      ["client", posted.data?.items],
      ["freelancer", work.data?.items],
    ] as const) {
      for (const job of items ?? []) {
        const note = jobTodo(job, role, now);
        if (note) entries.push({ key: `job-${job.id}`, href: `/jobs/${job.id}`, title: job.title, note });
      }
    }
  }
  return { entries, fees, money: paid.filter((job) => (credits.get(job.id) ?? 0n) > 0n), credits };
}

export function InboxButton() {
  const { address: me } = useAccount();
  const { entries, fees, money: ready, credits } = useInbox(me);
  const eth = useToken(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  if (!me) return null;

  const count = entries.length + ready.length + (fees > 0n ? 1 : 0);
  const close = () => panel.current?.hidePopover();
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={count > 0 ? `Your turn: ${plural(count, "thing")} to do` : "Your turn: nothing to do"}
        className="relative grid size-11 shrink-0 place-items-center rounded-md hover:bg-sunken"
      >
        <svg
          viewBox="0 0 20 20"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 14V9a6 6 0 0 1 12 0v5l1.5 1.5h-15Z" />
          <path d="M8 18h4" strokeLinecap="round" />
        </svg>
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-xs font-bold text-accent-ink tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      {/* A native popover closes with Escape or a click outside and gives the focus back to the button. */}
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="region"
        aria-label="Your turn"
        className="fixed inset-[4rem_max(1rem,calc((100vw-72rem)/2+1.5rem))_auto_auto] m-0 max-h-[calc(100dvh-6rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border bg-surface text-ink shadow-xl"
      >
        <p className="border-b px-4 py-3 font-display text-lg font-bold">Your turn</p>
        {count === 0 ? (
          <p className="px-4 py-5 text-muted">Nothing needs you right now.</p>
        ) : (
          <ul className="divide-y">
            {ready.map((job) => (
              <MoneyRow key={job.id} job={job} amount={credits.get(job.id)!} onOpen={close} />
            ))}
            {fees > 0n && (
              <Row
                href="/jury"
                title={`${money(fees, eth)} from the court`}
                note="Your juror reward is ready to withdraw"
                onOpen={close}
              />
            )}
            {entries.map(({ key, ...entry }) => (
              <Row key={key} {...entry} onOpen={close} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function MoneyRow({ job, amount, onOpen }: { job: JobSummary; amount: bigint; onOpen: () => void }) {
  const token = useToken(job.token);
  return (
    <Row
      href={`/jobs/${job.id}`}
      title={`${money(amount, token)} ready to withdraw`}
      note={job.title}
      onOpen={onOpen}
    />
  );
}

function Row({ href, title, note, onOpen }: Omit<Entry, "key"> & { onOpen: () => void }) {
  return (
    <li>
      <Link
        href={href}
        onClick={onOpen}
        className="block px-4 py-3 -outline-offset-2 hover:bg-sunken focus-visible:-outline-offset-3"
      >
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted">{note}</span>
      </Link>
    </li>
  );
}
