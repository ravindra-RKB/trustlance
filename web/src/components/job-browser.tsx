"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { JOB_CATEGORIES, JOB_STATUSES } from "@trustlance/indexer/types";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { plural } from "@/lib/format";
import { STATUS_INFO } from "@/lib/milestones";
import { useApi, useAppConfig } from "./config-provider";
import { JobList } from "./job-card";
import { Button, Empty, LoadError, Loading } from "./ui";

const PAGE_SIZE = 10;

export function JobBrowser() {
  const api = useApi();
  const { contracts } = useAppConfig();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // The address bar holds the filters, so a search can be shared and the back button works.
  const read = (key: string) => params.get(key) ?? "";
  const page = Math.max(1, Number(read("page")) || 1);
  const filters = {
    search: read("search"),
    category: read("category"),
    status: read("status"),
    token: read("token"),
    sort: read("sort"),
  };
  const filtered = Object.values(filters).some(Boolean);

  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: key === "page" });
  }

  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["jobs", filters, page],
    queryFn: () => api.jobs({ ...filters, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    placeholderData: keepPreviousData,
    refetchInterval: 10_000,
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
      <form
        role="search"
        aria-label="Filter jobs"
        className="space-y-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <SearchBox value={filters.search} onChange={(value) => update("search", value)} />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
          <Select label="Status" value={filters.status} onChange={(value) => update("status", value)}>
            <option value="">Any status</option>
            {JOB_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_INFO[status].label}
              </option>
            ))}
          </Select>
          <Select label="Category" value={filters.category} onChange={(value) => update("category", value)}>
            <option value="">Any category</option>
            {JOB_CATEGORIES.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
          <Select label="Paid in" value={filters.token} onChange={(value) => update("token", value)}>
            <option value="">Any currency</option>
            <option value="eth">ETH</option>
            <option value={contracts.stablecoin}>mUSD</option>
          </Select>
          <Select label="Sort by" value={filters.sort} onChange={(value) => update("sort", value)}>
            <option value="">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </div>
        {filtered && (
          <Button variant="quiet" onClick={() => router.replace(pathname, { scroll: false })}>
            Clear filters
          </Button>
        )}
      </form>

      <div>
        <p role="status" className="mb-4 text-muted">
          {data
            ? `${plural(data.total, "job")}${filtered ? ` ${data.total === 1 ? "matches" : "match"} your filters` : ""}`
            : "Loading jobs"}
          {data && isFetching ? <span className="sr-only">, updating</span> : null}
        </p>
        {error && !data ? (
          <LoadError error={error} retry={refetch} />
        ) : !data ? (
          <Loading label="Loading jobs" />
        ) : data.items.length === 0 ? (
          <Empty title={filtered ? "No job matches these filters" : "No jobs yet"}>
            {filtered
              ? "Try a shorter search or remove a filter."
              : "Post the first one. It takes about two minutes."}
          </Empty>
        ) : (
          <JobList jobs={data.items} label="Jobs" />
        )}
        {data && data.total > PAGE_SIZE && (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-4">
            <Button
              variant="secondary"
              disabled={page === 1}
              onClick={() => update("page", String(page - 1))}
            >
              Previous
            </Button>
            <span className="tabular-nums">
              Page {page} of {Math.ceil(data.total / PAGE_SIZE)}
            </span>
            <Button
              variant="secondary"
              disabled={page * PAGE_SIZE >= data.total}
              onClick={() => update("page", String(page + 1))}
            >
              Next
            </Button>
          </nav>
        )}
      </div>
    </div>
  );
}

/** Waits for a pause in typing before it changes the address bar. */
function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState(value);
  // Follow changes made elsewhere (back button, "Clear filters") without undoing what is being typed.
  if (value !== seen) {
    setSeen(value);
    if (value !== sent) setText(value);
    setSent(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => {
      setSent(text);
      onChange(text);
    }, 350);
    return () => clearTimeout(timer);
  });
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">Search</span>
      <input
        type="search"
        value={text}
        maxLength={100}
        placeholder="Title, text or skill"
        onChange={(event) => setText(event.target.value)}
        className="field"
      />
    </label>
  );
}

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field">
        {children}
      </select>
    </label>
  );
}
