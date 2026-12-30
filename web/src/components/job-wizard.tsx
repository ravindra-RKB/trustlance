"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { JOB_CATEGORIES } from "@trustlance/indexer/types";
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Address, formatUnits, isAddress, parseUnits } from "viem";
import { useAccount, useBalance } from "wagmi";
import { createJobPlan, faucetPlan, type JobDraft } from "@/lib/actions";
import { formatDate, percent, plural, sameAddress } from "@/lib/format";
import { money, useChainTime, useFactoryTerms, useToken, useTokenAccount } from "@/lib/hooks";
import { type JobTemplate, splitBudget, TEMPLATES } from "@/lib/templates";
import { useAppConfig } from "./config-provider";
import { Tally } from "./tally";
import { useTx } from "./tx";
import { Button, Field, Loading, Person } from "./ui";

/** `share` is the weight of a milestone when a total is divided. Without a template all are equal. */
type Row = { id: number; title: string; amount: string; date: string; share?: number };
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

// ---------------------------------------------------------------------- draft

const DRAFT_KEY = "trustlance.job-draft";

/** The draft stays in this browser. A stored value from an older version of the form is ignored. */
function loadDraft(): Draft | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    if (!saved || typeof saved !== "object") return null;
    const sameShape = Object.entries(EMPTY).every(
      ([key, value]) => typeof saved[key as keyof Draft] === typeof value,
    );
    const rowsAreFine =
      Array.isArray(saved.rows) &&
      saved.rows.length > 0 &&
      saved.rows.every(
        (row) =>
          typeof row?.id === "number" &&
          [row.title, row.amount, row.date].every((value) => typeof value === "string"),
      );
    return sameShape && rowsAreFine ? saved : null;
  } catch {
    return null;
  }
}

function saveDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Without storage the form still works, it just forgets.
  }
}

/** Parts of a template the client has not filled in yet, like "[topic]". */
const PLACEHOLDERS = new Set(TEMPLATES.flatMap(({ description }) => description.match(/\[[^\]]+\]/g) ?? []));
const openPlaceholders = (text: string) => [...PLACEHOLDERS].filter((part) => text.includes(part));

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
    const open = openPlaceholders(draft.description);
    if (open.length > 0) errors.description = `Replace ${open.join(" and ")} with your own words.`;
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

const never = () => () => {};

/** Waits for the browser, because the server cannot know whether a draft is stored there. */
export function JobWizard() {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return inBrowser ? <Wizard /> : <Loading label="Loading the form" />;
}

function Wizard() {
  const { contracts } = useAppConfig();
  const [step, setStep] = useState(0);
  const [saved] = useState(loadDraft);
  const [restored, setRestored] = useState(saved !== null);
  const [draft, setDraft] = useState(saved ?? EMPTY);
  const [budget, setBudget] = useState("");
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

  const set = (change: Partial<Draft>) => {
    const changed = { ...draft, ...change };
    setDraft(changed);
    saveDraft(changed);
  };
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

  // A template replaces the text, so it is only offered while there is no text of the client's own.
  const showTemplates =
    !draft.description.trim() || TEMPLATES.some(({ description }) => description === draft.description);

  function applyTemplate(template: JobTemplate) {
    setErrors({});
    set({
      category: template.category,
      description: template.description,
      skills: template.skills,
      rows: template.milestones.map(({ title, share, days }, index) => ({
        id: index + 1,
        title,
        share,
        amount: "",
        date: chainTime ? isoDate(chainTime + days * 86_400) : "",
      })),
    });
  }

  function divide() {
    const total = parseAmount(budget, token.decimals);
    if (!total) {
      setErrors({ budget: `Enter an amount above zero with up to ${token.decimals} decimals.` });
      return;
    }
    // Even parts can have many decimals, so they are cut to 4 for ETH and to cents for the test dollar.
    const smallest = 10n ** BigInt(token.decimals - (draft.currency === "usd" ? 2 : 4));
    const weights = draft.rows.every((row) => row.share)
      ? draft.rows.map((row) => row.share!)
      : draft.rows.map(() => 1);
    const parts = splitBudget(total, weights, smallest);
    setErrors({});
    set({
      rows: draft.rows.map((row, index) => ({ ...row, amount: formatUnits(parts[index]!, token.decimals) })),
    });
  }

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

      {restored && step === 0 && (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-funded pl-4"
        >
          <p>This is the draft you started earlier. It is saved only in this browser.</p>
          <Button
            variant="quiet"
            onClick={() => {
              saveDraft(null);
              setDraft(EMPTY);
              setErrors({});
              setRestored(false);
            }}
          >
            Start over
          </Button>
        </div>
      )}

      <form ref={form} noValidate onSubmit={next} className="space-y-6">
        {step === 0 && (
          <>
            {showTemplates && (
              <div role="group" aria-label="Templates">
                <p className="mb-2 text-muted">Start with a template, or write your own.</p>
                <div className="flex flex-wrap gap-2">
                  {TEMPLATES.map((template) => (
                    <button
                      key={template.name}
                      type="button"
                      aria-pressed={template.description === draft.description}
                      onClick={() => applyTemplate(template)}
                      className={`min-h-11 rounded-md px-4 font-semibold ${
                        template.description === draft.description
                          ? "bg-ink text-canvas"
                          : "border bg-surface hover:bg-sunken"
                      }`}
                    >
                      {template.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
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
                  className="field min-h-48"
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
            {draft.rows.length > 1 && (
              <div className="flex flex-wrap items-start gap-3 rounded-lg bg-sunken p-5">
                <div className="min-w-0 flex-1 basis-56">
                  <Field
                    label={`Whole budget in ${token.symbol} (optional)`}
                    error={errors.budget}
                    hint={
                      draft.rows.every((row) => row.share)
                        ? `Divides it ${draft.rows.map((row) => row.share).join("/")} over the milestones below.`
                        : "Divides it evenly over the milestones below."
                    }
                  >
                    {(props) => (
                      <input
                        {...props}
                        className="field tabular-nums"
                        inputMode="decimal"
                        autoComplete="off"
                        value={budget}
                        onChange={(event) => setBudget(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          divide();
                        }}
                      />
                    )}
                  </Field>
                </div>
                <Button variant="secondary" className="mt-7.5" onClick={divide}>
                  Divide
                </Button>
              </div>
            )}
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
        onClick={() => {
          if (!terms) return;
          const allowance = isToken ? (account?.allowance ?? 0n) : 0n;
          const plan = createJobPlan(config, job, token, terms.feeBps, allowance);
          review({
            ...plan,
            onSuccess: (receipt) => {
              saveDraft(null);
              return plan.onSuccess?.(receipt);
            },
          });
        }}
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
