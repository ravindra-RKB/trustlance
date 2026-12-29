import type {
  DisputeDetail,
  DisputeListResponse,
  JobDetail,
  JobListResponse,
  ProfileResponse,
  StatsResponse,
} from "@trustlance/indexer/types";

export class NotFoundError extends Error {}

async function get<T>(base: string, path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error(
      "The indexer cannot be reached. Your money is safe in the contracts; try again in a moment.",
    );
  }
  if (response.status === 404) throw new NotFoundError("Not found");
  if (!response.ok) throw new Error(`The indexer answered with an error (${response.status}).`);
  return (await response.json()) as T;
}

export type JobFilters = {
  search?: string;
  category?: string;
  status?: string;
  token?: string;
  sort?: string;
  client?: string;
  freelancer?: string;
  limit?: number;
  offset?: number;
};

export function createApi(base: string) {
  return {
    jobs(filters: JobFilters) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) if (value) query.set(key, String(value));
      return get<JobListResponse>(base, `/api/jobs?${query}`);
    },
    job: (address: string) => get<JobDetail>(base, `/api/jobs/${encodeURIComponent(address)}`),
    applications: (address: string) => get<JobListResponse>(base, `/api/accounts/${address}/applications`),
    disputes: (juror?: string) =>
      get<DisputeListResponse>(base, `/api/disputes${juror ? `?juror=${juror}` : ""}`),
    dispute: (id: string) => get<DisputeDetail>(base, `/api/disputes/${encodeURIComponent(id)}`),
    profile: (address: string) => get<ProfileResponse>(base, `/api/profiles/${encodeURIComponent(address)}`),
    stats: () => get<StatsResponse>(base, "/api/stats"),

    /** Waits until the indexer has processed `block`, so the page never shows the state before your action. */
    async waitForBlock(block: bigint, timeout = 20_000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const status = await get<Record<string, { block: { number: number } }>>(base, "/status").catch(
          () => null,
        );
        if (status && Object.values(status).every((chain) => BigInt(chain.block?.number ?? 0) >= block))
          return;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    },
  };
}

export type Api = ReturnType<typeof createApi>;
