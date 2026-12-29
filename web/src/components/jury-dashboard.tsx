"use client";

import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { parseUnits } from "viem";
import { useAccount } from "wagmi";
import { faucetPlan, stakePlan, unstakePlan, withdrawFeesPlan } from "@/lib/actions";
import { formatDuration, plural, sameAddress } from "@/lib/format";
import {
  money,
  type Token,
  useChainTime,
  useCourtTerms,
  useJuror,
  useToken,
  useTokenAccount,
} from "@/lib/hooks";
import { CaseCard } from "./case-list";
import { useApi, useAppConfig } from "./config-provider";
import { ConnectPrompt } from "./connect-prompt";
import { TxButton, useTx } from "./tx";
import { Button, Empty, Field, LoadError, Loading, Panel } from "./ui";

export function JuryDashboard() {
  const api = useApi();
  const { address: me } = useAccount();
  const now = useChainTime();
  const terms = useCourtTerms();
  const { data, error, refetch } = useQuery({
    queryKey: ["disputes"],
    queryFn: () => api.disputes(),
    refetchInterval: 5_000,
  });

  const mine = data?.items.filter((item) => item.jurors.some((juror) => sameAddress(juror.juror, me))) ?? [];
  const others = data?.items.filter((item) => !mine.includes(item)) ?? [];

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-10 max-lg:order-2">
        {error && !data ? (
          <LoadError error={error} retry={refetch} />
        ) : !data || !terms || now === null ? (
          <Loading label="Loading cases" />
        ) : (
          <>
            {me && (
              <section aria-labelledby="my-cases">
                <h2 id="my-cases" className="mb-4 text-2xl font-bold">
                  Your cases
                </h2>
                {mine.length === 0 ? (
                  <Empty title="You have not been drawn yet">
                    Stake tokens to be in the pool. New cases show up here when you are drawn.
                  </Empty>
                ) : (
                  <ul className="space-y-4">
                    {mine.map((dispute) => (
                      <li key={dispute.id}>
                        <CaseCard dispute={dispute} now={now} drawTimeout={terms.drawTimeout} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            <section aria-labelledby="all-cases">
              <h2 id="all-cases" className="mb-4 text-2xl font-bold">
                {me && mine.length > 0 ? "Other cases" : "All cases"}
              </h2>
              {others.length === 0 ? (
                <Empty title={mine.length > 0 ? "No other cases" : "No disputes so far"} />
              ) : (
                <ul className="space-y-4">
                  {others.map((dispute) => (
                    <li key={dispute.id}>
                      <CaseCard dispute={dispute} now={now} drawTimeout={terms.drawTimeout} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <div className="space-y-6">
        {me ? (
          <StakePanel />
        ) : (
          <ConnectPrompt title="Become a juror" demo="Demo: Juror 1">
            Connect a wallet to stake test tokens and join the pool.
          </ConnectPrompt>
        )}
        {terms && <Rules terms={terms} />}
      </div>
    </div>
  );
}

function StakePanel() {
  const config = useAppConfig();
  const { address: me } = useAccount();
  const { stakeToken, court } = config.contracts;
  const juror = useJuror();
  const terms = useCourtTerms();
  const wallet = useTokenAccount(stakeToken, court);
  const eth = useToken(null);
  const token: Token = { address: stakeToken, symbol: "TLJ", decimals: 18 };
  if (!juror || !terms || !wallet || !me) return <Loading label="Loading your stake" />;

  const free = juror.staked - juror.locked;
  return (
    <Panel title="Your stake">
      <dl className="space-y-2">
        <Row name="Staked" value={money(juror.staked, token)} strong />
        <Row name="Locked in open cases" value={money(juror.locked, token)} />
        <Row name="In your wallet" value={money(wallet.balance, token)} />
        <Row name="Jurors in the pool" value={String(juror.poolSize)} />
      </dl>
      {juror.ethCredit > 0n && (
        <div className="mt-4 rounded-md bg-sunken p-4">
          <p>
            The court owes you <strong>{money(juror.ethCredit, eth)}</strong>.
          </p>
          <TxButton className="mt-3" plan={() => withdrawFeesPlan(config, juror.ethCredit, eth, me)}>
            Withdraw {money(juror.ethCredit, eth)}
          </TxButton>
        </div>
      )}
      <div className="mt-5 space-y-5 border-t pt-5">
        <AmountForm
          label="Stake TLJ"
          hint={`At least ${money(terms.stakePerCase, token)} in total. Each case locks that much.`}
          submitLabel="Stake"
          max={wallet.balance}
          check={(amount) =>
            juror.staked + amount < terms.stakePerCase
              ? `Your total stake must be at least ${money(terms.stakePerCase, token)}.`
              : null
          }
          plan={(amount) => stakePlan(config, amount, wallet.allowance, token, terms.stakePerCase)}
        />
        {juror.staked > 0n && (
          <AmountForm
            label="Take back TLJ"
            hint={
              juror.pendingDraws > 0
                ? "Not possible while jurors are being drawn. Try again when the draw is done."
                : `${money(free, token)} is not locked. Leave nothing, or at least ${money(terms.stakePerCase, token)}.`
            }
            submitLabel="Take back"
            secondary
            max={free}
            disabled={juror.pendingDraws > 0 || free === 0n}
            check={(amount) => {
              const rest = juror.staked - amount;
              return rest > 0n && rest < terms.stakePerCase
                ? `What stays must be nothing or at least ${money(terms.stakePerCase, token)}.`
                : null;
            }}
            plan={(amount) => unstakePlan(config, amount, token)}
          />
        )}
        {wallet.balance < terms.stakePerCase && (
          <TxButton
            variant="secondary"
            plan={() => faucetPlan(stakeToken, token.symbol, money(wallet.faucetAmount, token))}
          >
            Get {money(wallet.faucetAmount, token)} for testing
          </TxButton>
        )}
      </div>
    </Panel>
  );
}

function Row({ name, value, strong }: { name: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{name}</dt>
      <dd className={strong ? "font-display text-xl font-bold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}

function AmountForm({
  label,
  hint,
  submitLabel,
  max,
  disabled,
  secondary,
  check,
  plan,
}: {
  label: string;
  hint: string;
  submitLabel: string;
  max: bigint;
  disabled?: boolean;
  secondary?: boolean;
  check: (amount: bigint) => string | null;
  plan: (amount: bigint) => Parameters<ReturnType<typeof useTx>>[0];
}) {
  const review = useTx();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const amount = /^\d+(\.\d{1,18})?$/.test(text.trim()) ? parseUnits(text.trim(), 18) : 0n;
    const problem =
      amount === 0n
        ? "Enter an amount above zero."
        : amount > max
          ? "You do not have that much."
          : check(amount);
    setError(problem);
    if (!problem) review(plan(amount));
  }

  return (
    <form noValidate onSubmit={submit}>
      <Field label={label} hint={hint} error={error}>
        {(props) => (
          <div className="flex gap-2">
            <input
              {...props}
              className="field min-w-0 flex-1 tabular-nums"
              inputMode="decimal"
              autoComplete="off"
              disabled={disabled}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <Button type="submit" variant={secondary ? "secondary" : "primary"} disabled={disabled}>
              {submitLabel}
            </Button>
          </div>
        )}
      </Field>
    </form>
  );
}

function Rules({ terms }: { terms: NonNullable<ReturnType<typeof useCourtTerms>> }) {
  const eth = useToken(null);
  return (
    <Panel title="How a case runs">
      <ol className="list-decimal space-y-2.5 pl-5 marker:font-semibold">
        <li>{plural(3, "juror")} are drawn. Nobody who is part of the job can be picked.</li>
        <li>
          They have {formatDuration(terms.commitPeriod)} to cast a sealed vote that nobody can read or copy.
        </li>
        <li>
          Then they have {formatDuration(terms.revealPeriod)} to reveal it. Not revealing costs the locked
          stake.
        </li>
        <li>
          The majority wins and shares {money(terms.arbitrationFee, eth)}. A tie, or fewer than two revealed
          votes, splits the money in half.
        </li>
      </ol>
      <p className="mt-3 text-sm text-muted">
        If no jurors can be drawn within {formatDuration(terms.drawTimeout)}, the money is also split in half,
        so it can never get stuck.
      </p>
    </Panel>
  );
}
