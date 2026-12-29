"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { LOCAL_CHAIN_ID } from "@/lib/config";
import { demoLabel } from "@/lib/demo-wallets";
import { formatAmount, formatDate, plural, sameAddress } from "@/lib/format";
import { useApi, useAppConfig } from "./config-provider";
import { JobList } from "./job-card";
import { CopyButton, Empty, LoadError, Loading, Person, Stars } from "./ui";

export function ProfileView({ address }: { address: Address }) {
  const api = useApi();
  const { chainId } = useAppConfig();
  const { address: me } = useAccount();
  const { data, error, refetch } = useQuery({
    queryKey: ["profile", address],
    queryFn: () => api.profile(address),
    refetchInterval: 10_000,
  });
  if (error && !data) return <LoadError error={error} retry={refetch} />;
  if (!data) return <Loading label="Loading profile" />;

  const average = data.ratingCount ? data.ratingSum / data.ratingCount : 0;
  const label = chainId === LOCAL_CHAIN_ID ? demoLabel(address) : null;
  const facts = [
    [
      data.jobsAsFreelancer,
      plural(data.jobsAsFreelancer, "job", "jobs").replace(/^\d+ /, "") + " completed as freelancer",
    ],
    [
      data.jobsAsClient,
      plural(data.jobsAsClient, "job", "jobs").replace(/^\d+ /, "") + " completed as client",
    ],
    [formatAmount(BigInt(data.staked), 18), "TLJ staked as juror"],
  ] as const;

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
            {sameAddress(address, me) ? "Your public profile" : (label ?? "Public profile")}
          </h1>
          <p className="mt-3 font-mono text-sm break-all text-muted">{address}</p>
        </div>
        <CopyButton value={address}>Copy address</CopyButton>
      </header>

      <div className="mt-8 grid gap-8 border-y py-8 sm:grid-cols-[auto_1fr] sm:gap-16">
        <div>
          {data.ratingCount > 0 ? (
            <>
              <p className="font-display text-6xl font-extrabold tabular-nums">{average.toFixed(1)}</p>
              <Stars value={average} label={`${average.toFixed(1)} out of 5 stars`} />
              <p className="text-muted">from {plural(data.ratingCount, "rating")}</p>
            </>
          ) : (
            <p className="font-display text-2xl font-bold">No ratings yet</p>
          )}
        </div>
        <dl className="space-y-2">
          {facts.map(([value, name]) => (
            <div key={name} className="flex items-baseline gap-3">
              <dd className="order-first min-w-16 text-right font-display text-2xl font-bold tabular-nums">
                {value}
              </dd>
              <dt className="order-last">{name}</dt>
            </div>
          ))}
        </dl>
      </div>
      <p className="mt-4 max-w-2xl text-sm text-muted">
        This record lives in a contract without an owner. Nobody can edit, sell or delete it. It shows that
        jobs were paid, not who the people behind the addresses are.
      </p>

      <section aria-labelledby="ratings" className="mt-12">
        <h2 id="ratings" className="mb-4 text-2xl font-bold">
          Ratings
        </h2>
        {data.ratings.length === 0 ? (
          <p className="text-muted">Only the other side of a completed job can leave a rating here.</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {data.ratings.map((rating) => (
              <li key={`${rating.jobId}-${rating.rater}`} className="rounded-lg border bg-surface p-5">
                <Stars value={rating.stars} />
                {rating.comment && <p className="mt-2 break-words">{rating.comment}</p>}
                <p className="mt-2 text-sm text-muted">
                  <Person address={rating.rater} /> for{" "}
                  <Link href={`/jobs/${rating.jobId}`} className="prose-link">
                    {rating.jobTitle}
                  </Link>
                  , {formatDate(rating.timestamp)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="completed" className="mt-12">
        <h2 id="completed" className="mb-4 text-2xl font-bold">
          Completed jobs
        </h2>
        {data.jobs.length === 0 ? (
          <Empty title="No completed jobs yet" />
        ) : (
          <JobList jobs={data.jobs} label="Completed jobs" />
        )}
      </section>
    </div>
  );
}
