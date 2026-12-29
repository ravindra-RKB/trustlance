"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { JOB_CATEGORIES } from "@trustlance/indexer/types";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type Address, isAddress, parseUnits } from "viem";
import { useAccount, useBalance } from "wagmi";
import { createJobPlan, faucetPlan, type JobDraft } from "@/lib/actions";
import { formatDate, percent, plural, sameAddress } from "@/lib/format";
import { money, useChainTime, useFactoryTerms, useToken, useTokenAccount } from "@/lib/hooks";
import { useAppConfig } from "./config-provider";
import { Tally } from "./tally";
import { useTx } from "./tx";
import { Button, Field, Person } from "./ui";

type Row = { id: number; title: string; amount: string; date: string };
type Draft = {
  title: string;
  category: string;
  description: string;
  skills: string;
  currency: "eth" | "usd";
  reviewDays: string;
  rows: Row[];
  hire: "open" | "invite";
  freelancer: string;
};

const EMPTY: Draft = {
  title: "",
  category: "",
  description: "",
  skills: "",
  currency: "eth",
  reviewDays: "5",
  rows: [{ id: 1, title: "", amount: "", date: "" }],
  hire: "open",
  freelancer: "",
};
const STEPS = ["The work", "Milestones", "Freelancer", "Check and fund"];
const MAX_MILESTONES = 20;

type Errors = Record<string, string>;

/** A date means the end of that day where the client lives. */
const endOfDay = (date: string) => Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);
const isoDate = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

function parseAmount(text: string, decimals: number): bigint | null {
  if (!/^\d+(\.\d+)?$/.test(text.trim())) return null;
  const [, fraction = ""] = text.trim().split(".");
  if (fraction.length > decimals) return null;
  return parseUnits(text.trim(), decimals);
}

function validate(step: number, draft: Draft, decimals: number, now: number, me?: string): Errors {
  const errors: Errors = {};
  if (step === 0) {
    if (draft.title.trim().length < 5) errors.title = "Write a title with at least 5 characters.";
    if (!draft.category) errors.category = "Choose a category.";
    if (draft.description.trim().length < 20)
      errors.description = "Describe the work in at least 20 characters.";
  }
  if (step === 1) {
    draft.rows.forEach((row, index) => {
      if (!row.title.trim()) errors[`title-${row.id}`] = "Name what will be delivered.";
      const amount = parseAmount(row.amount, decimals);
      if (amount === null || amount === 0n) {
        errors[`amount-${row.id}`] = `Enter an amount above zero with up to ${decimals} decimals, like 0.5.`;
      }
      const previous = draft.rows[index - 1]?.date;
      if (!row.date) errors[`date-${row.id}`] = "Choose a deadline.";
      else if (endOfDay(row.date) <= now) errors[`date-${row.id}`] = "The deadline must be in the future.";
      else if (previous && row.date < previous) {
        errors[`date-${row.id}`] = "This is earlier than the deadline of the milestone before.";
      }
    });
    const days = Number(draft.reviewDays);
    if (!Number.isInteger(days) || days < 1 || days > 30) errors.reviewDays = "Enter 1 to 30 whole days.";
  }
  if (step === 2 && draft.hire === "invite") {
    if (!isAddress(draft.freelancer.trim(), { strict: true })) {
      errors.freelancer =
        "This is not a valid address. Copy it again; it starts with 0x and has 42 characters.";
    } else if (sameAddress(draft.freelancer.trim(), me)) {
      errors.freelancer = "This is your own address. You cannot hire yourself.";
    }
  }
  return errors;
}

export function JobWizard() {
  const { contracts } = useAppConfig();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const { address: me } = useAccount();
  const chainTime = useChainTime();
  const token = useToken(draft.currency === "usd" ? contracts.stablecoin : null);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);

  // Screen reader and keyboard users continue at the new step, not at the button they just left.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [step]);

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  const setRow = (id: number, change: Partial<Row>) =>
    set({ rows: draft.rows.map((row) => (row.id === id ? { ...row, ...change } : row)) });

  function next(event: FormEvent) {
    event.preventDefault();
    const found = validate(step, draft, token.decimals, chainTime ?? 0, me);
    setErrors(found);
    if (Object.keys(found).length === 0) setStep(step + 1);
    else
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  }

  const minDate = chainTime ? isoDate(chainTime + 86_400) : undefined;

  return (
    <div className="max-w-3xl">
      <ol className="mb-8 grid grid-cols-4 gap-1" aria-label="Steps">
        {STEPS.map((name, index) => (
          <li key={name} aria-current={index === step ? "step" : undefined}>
            <span aria-hidden="true" className={`block h-2 ${index <= step ? "bg-ink" : "bg-line"}`} />
            <span
              className={`mt-1.5 block text-sm ${index === step ? "font-bold" : "text-muted max-sm:sr-only"}`}
            >
              {name}
              {index < step && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        ))}
      </ol>

      <h2 ref={heading} tabIndex={-1} className="mb-6 text-2xl font-bold outline-none">
        {STEPS[step]}
      </h2>

      <form ref={form} noValidate onSubmit={next} className="space-y-6">
        {step === 0 && (
          <>
            <Field label="Title" error={errors.title}>
              {(props) => (
                <input
                  {...props}
                  className="field"
                  maxLength={120}
                  value={draft.title}
                  onChange={(event) => set({ title: event.target.value })}
                />
              )}
            </Field>
            <Field label="Category" error={errors.category}>
              {(props) => (
                <select
                  {...props}
                  className="field"
                  value={draft.category}
                  onChange={(event) => set({ category: event.target.value })}
                >
                  <option value="">Choose one</option>
                  {JOB_CATEGORIES.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              label="Description"
              error={errors.description}
              hint="Say what counts as finished. If there is a dispute, the jurors compare the work with this text."
            >
              {(props) => (
                <textarea
                  {...props}
                  className="field min-h-40"
                  maxLength={1500}
                  value={draft.description}
                  onChange={(event) => set({ description: event.target.value })}
                />
              )}
            </Field>
            <Field label="Skills (optional)" hint="Up to 10, separated by commas.">
              {(props) => (
                <input
                  {...props}
                  className="field"
                  maxLength={200}
                  value={draft.skills}
                  onChange={(event) => set({ skills: event.target.value })}
                />
              )}
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field label="Pay in">
                {(props) => (
                  <select
                    {...props}
                    className="field"
                    value={draft.currency}
                    onChange={(event) => set({ currency: event.target.value as Draft["currency"] })}
                  >
                    <option value="eth">ETH</option>
                    <option value="usd">mUSD (test dollar)</option>
                  </select>
                )}
              </Field>
              <Field
                label="Days to review each delivery"
                error={errors.reviewDays}
                hint="If you stay silent this long, the freelancer can claim the payment."
              >
                {(props) => (
                  <input
                    {...props}
                    className="field"
                    type="number"
                    min={1}
                    max={30}
                    value={draft.reviewDays}
                    onChange={(event) => set({ reviewDays: event.target.value })}
                  />
                )}
              </Field>
            </div>
            <ol className="space-y-4">
              {draft.rows.map((row, index) => (
                <li key={row.id}>
                  <fieldset className="rounded-lg border bg-surface p-5">
                    <legend className="px-1 font-display text-lg font-bold">Milestone {index + 1}</legend>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <Field label="What is delivered" error={errors[`title-${row.id}`]}>
                          {(props) => (
                            <input
                              {...props}
                              className="field"
                              maxLength={120}
                              value={row.title}
                              onChange={(event) => setRow(row.id, { title: event.target.value })}
                            />
                          )}
                        </Field>
                      </div>
                      <Field label={`Amount in ${token.symbol}`} error={errors[`amount-${row.id}`]}>
                        {(props) => (
                          <input
                            {...props}
                            className="field tabular-nums"
                            inputMode="decimal"
                            autoComplete="off"
                            value={row.amount}
                            onChange={(event) => setRow(row.id, { amount: event.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="Deadline" error={errors[`date-${row.id}`]}>
                        {(props) => (
                          <input
                            {...props}
                            className="field"
                            type="date"
                            min={minDate}
                            value={row.date}
                            onChange={(event) => setRow(row.id, { date: event.target.value })}
                          />
                        )}
                      </Field>
                    </div>
                    {draft.rows.length > 1 && (
                      <Button
                        variant="quiet"
                        className="mt-2"
                        onClick={() => set({ rows: draft.rows.filter((item) => item.id !== row.id) })}
                      >
                        Remove milestone {index + 1}
                      </Button>
                    )}
                  </fieldset>
                </li>
              ))}
            </ol>
            {draft.rows.length < MAX_MILESTONES && (
              <Button
                variant="secondary"
                onClick={() =>
                  set({
                    rows: [
                      ...draft.rows,
                      {
                        id: Math.max(...draft.rows.map((row) => row.id)) + 1,
                        title: "",
                        amount: "",
                        date: "",
                      },
                    ],
                  })
                }
              >
                Add a milestone
              </Button>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <fieldset className="space-y-3">
              <legend className="mb-3 font-semibold">Who should do the work?</legend>
              <Choice
                name="hire"
                checked={draft.hire === "open"}
                onChange={() => set({ hire: "open" })}
                title="Accept applications"
                text="The job is listed as open. Freelancers apply and you pick one."
              />
              <Choice
                name="hire"
                checked={draft.hire === "invite"}
                onChange={() => set({ hire: "invite" })}
                title="Invite someone I know"
                text="Only the address you enter can accept the job."
              />
            </fieldset>
            {draft.hire === "invite" && (
              <Field label="Freelancer's wallet address" error={errors.freelancer}>
                {(props) => (
                  <input
                    {...props}
                    className="field font-mono"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="0x…"
                    value={draft.freelancer}
                    onChange={(event) => set({ freelancer: event.target.value })}
                  />
                )}
              </Field>
            )}
          </>
        )}

        {step < 3 && (
          <div className="flex justify-between gap-3 border-t pt-6">
            {step > 0 ? (
              <Button variant="secondary" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit">Continue</Button>
          </div>
        )}
      </form>

      {step === 3 && <Review draft={draft} back={() => setStep(2)} />}
    </div>
  );
}

function Choice({
  name,
  checked,
  onChange,
  title,
  text,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  text: string;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-lg border bg-surface p-4 ${checked ? "border-ink ring-1 ring-ink" : ""}`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-1 size-4 accent-ink"
      />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-muted">{text}</span>
      </span>
    </label>
  );
}

function Review({ draft, back }: { draft: Draft; back: () => void }) {
  const config = useAppConfig();
  const { address: me } = useAccount();
  const { openConnectModal } = useConnectModal();
  const review = useTx();
  const terms = useFactoryTerms();
  const isToken = draft.currency === "usd";
  const token = useToken(isToken ? config.contracts.stablecoin : null);
  const account = useTokenAccount(config.contracts.stablecoin, config.contracts.factory);
  const { data: eth } = useBalance({ address: me, query: { refetchInterval: 5_000 } });

  const job: JobDraft = {
    title: draft.title.trim(),
    description: draft.description.trim(),
    category: draft.category,
    skills: draft.skills
      .split(",")
      .map((skill) => skill.trim())
      .filter(Boolean)
      .slice(0, 10),
    reviewDays: Number(draft.reviewDays),
    freelancer: draft.hire === "invite" ? (draft.freelancer.trim() as Address) : null,
    milestones: draft.rows.map((row) => ({
      title: row.title.trim(),
      amount: parseAmount(row.amount, token.decimals) ?? 0n,
      deadline: endOfDay(row.date),
    })),
  };
  const total = job.milestones.reduce((sum, milestone) => sum + milestone.amount, 0n);
  const balance = isToken ? account?.balance : eth?.value;
  const missing = balance !== undefined && balance < total;

  let action: ReactNode;
  if (!me) action = <Button onClick={openConnectModal}>Connect wallet to fund</Button>;
  else {
    action = (
      <Button
        disabled={!terms || terms.paused || balance === undefined || missing}
        onClick={() =>
          terms &&
          review(createJobPlan(config, job, token, terms.feeBps, isToken ? (account?.allowance ?? 0n) : 0n))
        }
      >
        Fund with {money(total, token)}
      </Button>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border bg-surface p-5 sm:p-6">
        <p className="text-sm text-muted">{job.category}</p>
        <h3 className="text-2xl font-bold">{job.title}</h3>
        <p className="mt-2 whitespace-pre-line">{job.description}</p>
        {job.skills.length > 0 && <p className="mt-2 text-sm text-muted">Skills: {job.skills.join(", ")}</p>}
        <Tally
          milestones={job.milestones.map(({ amount }) => ({ amount: amount.toString(), state: "Funded" }))}
          className="mt-5 h-8"
        />
        <ol className="mt-3 divide-y">
          {job.milestones.map((milestone, index) => (
            <li key={index} className="flex flex-wrap justify-between gap-x-6 py-2.5">
              <span>
                {milestone.title}{" "}
                <span className="text-sm text-muted">by {formatDate(milestone.deadline)}</span>
              </span>
              <span className="font-semibold tabular-nums">{money(milestone.amount, token)}</span>
            </li>
          ))}
        </ol>
        <dl className="mt-3 space-y-1 border-t pt-4">
          <div className="flex justify-between gap-4 text-lg font-bold">
            <dt>You lock now</dt>
            <dd className="tabular-nums">{money(total, token)}</dd>
          </div>
          <div className="flex justify-between gap-4 text-sm text-muted">
            <dt>Platform fee, paid by the freelancer</dt>
            <dd>{terms ? percent(terms.feeBps) : "loading"}</dd>
          </div>
          <div className="flex justify-between gap-4 text-sm text-muted">
            <dt>Time to review each delivery</dt>
            <dd>{plural(job.reviewDays, "day")}</dd>
          </div>
          <div className="flex justify-between gap-4 text-sm text-muted">
            <dt>Freelancer</dt>
            <dd>{job.freelancer ? <Person address={job.freelancer} /> : "Open to applications"}</dd>
          </div>
        </dl>
      </div>

      {terms?.paused && (
        <p role="alert" className="border-l-4 border-submitted pl-3">
          New jobs are paused right now. Existing jobs are not affected.
        </p>
      )}
      {missing && (
        <div role="alert" className="border-l-4 border-disputed pl-3">
          <p>
            You have {money(balance, token)}, but this job needs {money(total, token)}.
          </p>
          {isToken && account && (
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() =>
                review(
                  faucetPlan(config.contracts.stablecoin, token.symbol, money(account.faucetAmount, token)),
                )
              }
            >
              Get {money(account.faucetAmount, token)} for testing
            </Button>
          )}
        </div>
      )}
      <div className="flex justify-between gap-3 border-t pt-6">
        <Button variant="secondary" onClick={back}>
          Back
        </Button>
        {action}
      </div>
    </div>
  );
}
