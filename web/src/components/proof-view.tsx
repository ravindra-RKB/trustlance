"use client";

import { escrowAbi, escrowFactoryAbi } from "@trustlance/contracts/abi";
import type { JobSummary, StatsResponse, VolumeDto } from "@trustlance/indexer/types";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type Address, erc20Abi, type PublicClient, zeroAddress } from "viem";
import { usePublicClient } from "wagmi";
import { plural } from "@/lib/format";
import { money, useToken } from "@/lib/hooks";
import { useApi, useAppConfig } from "./config-provider";
import { DemoBadge, Empty, LoadError, Loading } from "./ui";

const SHOWN = 50;

type Check = {
  token: Address | null;
  held: bigint;
  locked: bigint;
  credits: bigint;
  /** The factory knows this contract, so it runs the real escrow code. */
  genuine: boolean;
};

const isCovered = ({ held, locked, credits, genuine }: Check) => genuine && held >= locked + credits;

/** Reads every number at the same block, so a payment in between cannot look like a missing amount. */
async function checkOnChain(client: PublicClient, factory: Address, escrows: Address[]) {
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  const factoryCall = { address: factory, abi: escrowFactoryAbi, blockNumber } as const;
  const check = async (address: Address): Promise<Check> => {
    const [genuine, job] = await Promise.all([
      client.readContract({ ...factoryCall, functionName: "isEscrow", args: [address] }),
      client.readContract({ address, abi: escrowAbi, functionName: "getJob", blockNumber }),
    ]);
    const token = job.token === zeroAddress ? null : job.token;
    const held = token
      ? await client.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [address],
          blockNumber,
        })
      : await client.getBalance({ address, blockNumber });
    return { token, held, locked: job.lockedAmount, credits: job.totalCredits, genuine };
  };
  const [jobCount, checks] = await Promise.all([
    client.readContract({ ...factoryCall, functionName: "jobCount" }),
    Promise.all(escrows.map(check)),
  ]);
  return { blockNumber, jobCount: Number(jobCount), checks };
}

export function ProofView() {
  const api = useApi();
  const { chainId, contracts } = useAppConfig();
  const client = usePublicClient({ chainId });
  const jobs = useQuery({
    queryKey: ["jobs", "proof"],
    queryFn: () => api.jobs({ limit: SHOWN }),
    refetchInterval: 10_000,
  });
  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api.stats(), refetchInterval: 10_000 });
  const items = jobs.data?.items ?? [];
  const escrows = items.map((job) => job.id);
  const proof = useQuery({
    queryKey: ["proof", escrows],
    queryFn: () => checkOnChain(client!, contracts.factory, escrows),
    enabled: Boolean(client && jobs.data),
    placeholderData: (previous) => (previous?.checks.length === escrows.length ? previous : undefined),
    refetchInterval: 10_000,
  });

  const error = (!jobs.data && jobs.error) || (!stats.data && stats.error) || (!proof.data && proof.error);
  if (error) {
    return (
      <LoadError
        error={error}
        retry={() => {
          void jobs.refetch();
          void stats.refetch();
          void proof.refetch();
        }}
      />
    );
  }
  if (!jobs.data || !stats.data || !proof.data) return <Loading label="Asking the chain" />;
  if (items.length === 0) return <Empty title="There is no job yet, so nothing is locked" />;

  const { checks, blockNumber, jobCount } = proof.data;
  const short = checks.filter((check) => !isCovered(check)).length;
  // The list comes from the indexer. The factory's own counter shows whether it left something out.
  const missing = jobCount - jobs.data.total;
  return (
    <div className="space-y-16">
      <section aria-labelledby="result">
        <div
          className={`rounded-lg border-2 bg-surface p-6 sm:p-8 ${short ? "border-disputed" : "border-approved"}`}
        >
          <h2 id="result" className="text-3xl font-extrabold sm:text-4xl">
            {short > 0
              ? `${plural(short, "contract does", "contracts do")} not hold enough`
              : `${items.length === 1 ? "The contract holds" : `All ${items.length} contracts hold`} at least what ${items.length === 1 ? "it owes" : "they owe"}`}
          </h2>
          <p className="mt-2 text-muted">
            Checked at block {blockNumber.toLocaleString("en-US")}, repeated every ten seconds.
            {jobs.data.total > items.length && ` These are the newest ${items.length} jobs.`}
          </p>
          {missing > 0 && (
            <p role="alert" className="mt-3 font-semibold text-disputed">
              The factory has created {plural(missing, "more job")} than this list knows. The indexer may
              still be catching up.
            </p>
          )}
        </div>

        <div
          className="mt-6 overflow-x-auto rounded-lg border bg-surface"
          tabIndex={0}
          role="region"
          aria-label="Contracts"
        >
          <table className="w-full min-w-[44rem] text-left">
            <thead className="border-b text-sm text-muted">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">
                  Job
                </th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">
                  Holds
                </th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">
                  Locked
                </th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">
                  Ready to withdraw
                </th>
                <th scope="col" className="px-5 py-3 font-semibold">
                  Result
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((job, index) => (
                <ProofRow key={job.id} job={job} check={checks[index]!} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Volumes stats={stats.data} />
    </div>
  );
}

function ProofRow({ job, check }: { job: JobSummary; check: Check }) {
  const token = useToken(check.token);
  const covered = isCovered(check);
  return (
    <tr>
      <th scope="row" className="px-5 py-3 font-normal">
        <Link href={`/jobs/${job.id}`} className="prose-link font-semibold">
          {job.title}
        </Link>{" "}
        {job.demo && <DemoBadge />}
      </th>
      <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
        {money(check.held, token)}
      </td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{money(check.locked, token)}</td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{money(check.credits, token)}</td>
      <td className={`px-5 py-3 font-semibold ${covered ? "text-approved" : "text-disputed"}`}>
        {!check.genuine ? "Not from our factory" : covered ? "Covered" : "Too little"}
      </td>
    </tr>
  );
}

// --------------------------------------------------------------------- totals

const PARTS = [
  { key: "locked", name: "Locked in open milestones", tone: "funded" },
  { key: "toFreelancers", name: "Earned by freelancers", tone: "approved" },
  { key: "toClients", name: "Returned to clients", tone: "refunded" },
  { key: "fees", name: "Platform fees", tone: "submitted" },
] as const;

function Volumes({ stats }: { stats: StatsResponse }) {
  const { clientWins, freelancerWins, split } = stats.rulings;
  return (
    <section aria-labelledby="totals">
      <h2 id="totals" className="text-3xl font-bold">
        Where the money went
      </h2>
      <p className="mt-2 max-w-2xl text-muted">
        Every amount that was ever locked, by what happened to it. The four parts always add up to the total.
      </p>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {stats.volumes.map((volume) => (
          <Volume key={volume.token ?? "eth"} volume={volume} />
        ))}
      </div>
      <p className="mt-6 text-muted">
        Jury decisions so far: {clientWins} for the client, {freelancerWins} for the freelancer, {split} split
        in half. {plural(stats.jurors, "juror")} in the pool.
      </p>
    </section>
  );
}

function Volume({ volume }: { volume: VolumeDto }) {
  const token = useToken(volume.token);
  const total = BigInt(volume.total) || 1n;
  return (
    <div className="rounded-lg border bg-surface p-5 sm:p-6">
      <h3 className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="font-display text-3xl font-bold tabular-nums">{money(volume.total, token)}</span>
        <span className="font-sans text-base font-normal text-muted">in {plural(volume.jobs, "job")}</span>
      </h3>
      <div aria-hidden="true" className="mt-4 flex h-6 gap-[3px] overflow-hidden rounded">
        {PARTS.map(({ key, tone }) => {
          const share = Number((BigInt(volume[key]) * 10_000n) / total);
          return (
            share > 0 && <span key={key} style={{ flex: `${share} 1 3px`, background: `var(--${tone})` }} />
          );
        })}
      </div>
      <dl className="mt-4 space-y-1.5">
        {PARTS.map(({ key, name, tone }) => (
          <div key={key} className="flex items-baseline justify-between gap-4">
            <dt className="flex items-baseline gap-2.5">
              <span
                aria-hidden="true"
                className="size-3 rounded-sm"
                style={{ background: `var(--${tone})` }}
              />
              {name}
            </dt>
            <dd className="font-semibold tabular-nums">{money(volume[key], token)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
