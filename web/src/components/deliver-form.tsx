"use client";

import { useState } from "react";
import { type Address, type Hex, stringToBytes } from "viem";
import { submitWorkPlan } from "@/lib/actions";
import { safeUrl } from "@/lib/format";
import { hashFile, hashLink } from "@/lib/hash";
import { useAppConfig } from "./config-provider";
import { useTx } from "./tx";
import { Button, Field } from "./ui";

export function DeliverForm({
  escrow,
  milestone,
  reviewPeriod,
}: {
  escrow: Address;
  milestone: { position: number; title: string; amount: bigint };
  reviewPeriod: number;
}) {
  const { ipfsUpload } = useAppConfig();
  const review = useTx();
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function uploadFile() {
    if (!file) return;
    setUpload({ busy: true });
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/upload", { method: "POST", body });
      const result = (await response.json()) as { link?: string; error?: string };
      if (!response.ok || !result.link) throw new Error(result.error ?? "The upload failed.");
      setLink(result.link);
      setUpload({ busy: false });
    } catch (cause) {
      setUpload({ busy: false, error: (cause as Error).message });
    }
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const value = link.trim();
        if (!safeUrl(value)) return setError("Enter a full link that starts with https:// or ipfs://.");
        if (stringToBytes(value).length > 1000) return setError("This link is too long.");
        setError(null);
        const hash: Hex = file ? await hashFile(file) : hashLink(value);
        review(submitWorkPlan(escrow, milestone, value, hash, reviewPeriod));
      }}
    >
      <Field
        label="Link to your work"
        error={error}
        hint="A public link, for example to a repository, a design or a shared folder."
      >
        {(props) => (
          <input
            {...props}
            type="url"
            className="field"
            placeholder="https://"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
        )}
      </Field>
      <Field
        label="File (optional)"
        hint={
          ipfsUpload
            ? "Its fingerprint goes on the chain. You can also upload it to IPFS, where it is public."
            : "The file stays on your computer. Only its fingerprint goes on the chain, as proof of what you delivered."
        }
      >
        {(props) => (
          <input
            {...props}
            type="file"
            className="field"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {ipfsUpload && file && (
        <div>
          <Button variant="secondary" disabled={upload.busy} onClick={uploadFile}>
            {upload.busy ? "Uploading…" : "Upload to IPFS and fill in the link"}
          </Button>
          {upload.error && (
            <p role="alert" className="mt-2 text-sm font-semibold text-disputed">
              {upload.error}
            </p>
          )}
        </div>
      )}
      <Button type="submit">Review delivery</Button>
    </form>
  );
}
