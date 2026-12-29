"use client";

import type { EvidenceDto } from "@trustlance/indexer/types";
import { useState } from "react";
import { formatDateTime, safeUrl } from "@/lib/format";
import { hashFile, hashLink } from "@/lib/hash";
import { Person } from "./ui";

/** The delivered work, with a check that a downloaded file is the one the freelancer handed in. */
export function Delivery({ link, hash }: { link: string; hash: string | null }) {
  const [result, setResult] = useState<"same" | "different" | null>(null);
  const url = safeUrl(link);
  const hasFile = hash !== null && hash !== hashLink(link);
  return (
    <div className="mt-3">
      <p>
        <span className="text-muted">Delivered: </span>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="prose-link break-all">
            {link}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span className="break-all">{link}</span>
        )}
      </p>
      {hasFile && (
        <details className="mt-2">
          <summary className="prose-link w-fit text-sm">Check a file against the delivery</summary>
          <div className="mt-2 rounded-md bg-sunken p-4 text-sm">
            <label>
              <span className="mb-2 block">
                Choose the file you downloaded. It stays on your computer; only its fingerprint is compared.
              </span>
              <input
                type="file"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  setResult(file ? ((await hashFile(file)) === hash ? "same" : "different") : null);
                }}
              />
            </label>
            <p aria-live="polite" className="mt-2 font-semibold">
              {result === "same" && "This is exactly the file that was delivered."}
              {result === "different" && "This is not the file that was delivered."}
            </p>
            <p className="mt-2 font-mono text-xs break-all text-muted">{hash}</p>
          </div>
        </details>
      )}
    </div>
  );
}

export function EvidenceList({ items }: { items: EvidenceDto[] }) {
  return (
    <ul aria-label="Statements" className="mt-4 space-y-3">
      {items.map((item) => (
        <li key={item.id} className="border-l-4 border-line pl-3">
          <p className="break-words whitespace-pre-line">{item.text}</p>
          <p className="mt-1 text-sm text-muted">
            <Person address={item.party} />, {formatDateTime(item.timestamp)}
          </p>
        </li>
      ))}
    </ul>
  );
}
