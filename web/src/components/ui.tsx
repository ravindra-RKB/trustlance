"use client";

import Link from "next/link";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { LOCAL_CHAIN_ID } from "@/lib/config";
import { demoLabel } from "@/lib/demo-wallets";
import { sameAddress, shortAddress } from "@/lib/format";
import { useAccount } from "wagmi";
import { useAppConfig } from "./config-provider";

const VARIANTS = {
  primary: "px-5 bg-accent text-accent-ink hover:bg-accent-strong",
  secondary: "px-5 border border-ink/50 bg-transparent text-ink hover:bg-sunken",
  danger: "px-5 border border-disputed bg-transparent text-disputed hover:bg-disputed/10",
  quiet: "-mx-3 px-3 bg-transparent text-link underline underline-offset-4 hover:bg-sunken",
} as const;

export const buttonClass = (variant: keyof typeof VARIANTS = "primary") =>
  `inline-flex min-h-11 items-center justify-center rounded-md py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant]}`;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: { variant?: keyof typeof VARIANTS } & ComponentProps<"button">) {
  return <button type="button" {...props} className={`${buttonClass(variant)} ${className}`} />;
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: { variant?: keyof typeof VARIANTS } & ComponentProps<typeof Link>) {
  return <Link {...props} className={`${buttonClass(variant)} ${className}`} />;
}

const TONES: Record<string, string> = {
  accent: "bg-accent text-accent-ink",
  funded: "bg-funded/12 text-funded",
  submitted: "bg-submitted/12 text-submitted",
  approved: "bg-approved/12 text-approved",
  disputed: "bg-disputed/12 text-disputed",
  resolved: "bg-resolved/12 text-resolved",
  refunded: "bg-refunded/12 text-refunded",
};

export function Badge({ tone = "refunded", children }: { tone?: string; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-sm font-semibold whitespace-nowrap ${TONES[tone] ?? TONES.refunded}`}
    >
      {children}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span
      title="Created by the local demo script"
      className="inline-flex items-center rounded border border-dashed border-muted px-2 py-0.5 text-sm font-semibold text-muted"
    >
      Demo
    </span>
  );
}

export function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border bg-surface p-5 sm:p-6 ${className}`}>
      {title && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-xl font-bold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 max-w-3xl">
      <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
      {children && <div className="mt-3 text-lg text-muted">{children}</div>}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-semibold text-disputed">
          {error}
        </p>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-sunken ${className}`} />;
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-32" />
      <Skeleton className="h-32" />
      <Skeleton className="h-32" />
    </div>
  );
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-muted/60 px-6 py-10 text-center">
      <p className="font-display text-xl font-bold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-disputed bg-surface px-6 py-8">
      <p className="font-display text-xl font-bold">This page could not load its data</p>
      <p className="mt-2">{error.message}</p>
      <Button variant="secondary" className="mt-4" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/** Short address that links to the public profile. */
export function Person({ address }: { address: string }) {
  const { address: me } = useAccount();
  const { chainId } = useAppConfig();
  const label = chainId === LOCAL_CHAIN_ID ? demoLabel(address) : null;
  return (
    <Link href={`/profile/${address}`} title={address} className="prose-link whitespace-nowrap">
      {sameAddress(address, me) ? "You" : (label ?? "")}
      <span className="font-mono text-[0.92em]">
        {sameAddress(address, me) || label ? ` (${shortAddress(address)})` : shortAddress(address)}
      </span>
    </Link>
  );
}

export function Stars({ value, label }: { value: number; label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-0.5"
      role="img"
      aria-label={label ?? `${value} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <svg key={star} viewBox="0 0 20 20" className="size-4.5" aria-hidden="true">
          <path
            d="m10 1.8 2.5 5.3 5.8.8-4.2 4 1 5.8L10 14.9l-5.1 2.8 1-5.8-4.2-4 5.8-.8Z"
            fill={star <= Math.round(value) ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.3"
          />
        </svg>
      ))}
    </span>
  );
}

/** `value` may be a function, for text that is only known in the browser, like the address of this site. */
export function CopyButton({ value, children }: { value: string | (() => string); children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await navigator.clipboard.writeText(typeof value === "string" ? value : value()).then(
          () => setCopied(true),
          () => setCopied(false),
        );
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : children}</span>
    </Button>
  );
}
