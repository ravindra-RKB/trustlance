"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Abi, Address, Hash, TransactionReceipt } from "viem";
import { useAccount, useConfig, useSwitchChain } from "wagmi";
import {
  estimateFeesPerGas,
  estimateGas,
  readContract,
  simulateContract,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { ALL_ERRORS, readableError } from "@/lib/errors";
import { formatAmount } from "@/lib/format";
import { encodeFunctionData } from "viem";
import { useApi, useAppConfig } from "./config-provider";
import { Button } from "./ui";

export type TxStep = {
  /** Shown while this step runs, for example "Approve mUSD". */
  label: string;
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
  /** Only for calls whose cost changes between the estimate and the execution. */
  gas?: bigint;
};

export type TxPlan = {
  title: string;
  /** Plain sentences: what will be true after signing. */
  effects: string[];
  /** Every amount that moves. An empty list is shown as "No money moves". */
  moves: { amount: string; from: string; to: string }[];
  warning?: string;
  confirmLabel: string;
  steps: TxStep[];
  success: string;
  /** An amount that someone else can change at any moment. It is read again right before signing. */
  live?: {
    amount: bigint;
    address: Address;
    abi: Abi | readonly unknown[];
    functionName: string;
    args: readonly unknown[];
    replan: (amount: bigint) => TxPlan;
  };
  /** Called with the receipt of the last step. May return a link for the success screen. */
  onSuccess?: (receipt: TransactionReceipt) => { href: string; label: string } | void;
};

type Status =
  | { kind: "review"; changed?: boolean }
  | { kind: "wallet"; step: number }
  | { kind: "mining"; step: number; hash: Hash }
  | { kind: "syncing" }
  | { kind: "success"; hash: Hash; link?: { href: string; label: string } }
  | { kind: "error"; step: number; message: string };

const TxContext = createContext<((plan: TxPlan) => void) | null>(null);

/** Returns `review(plan)`, which opens the dialog. Nothing is sent before the user confirms there. */
export function useTx() {
  const review = useContext(TxContext);
  if (!review) throw new Error("TxProvider is missing");
  return review;
}

export function TxProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ plan: TxPlan; key: number } | null>(null);
  const review = useCallback(
    (plan: TxPlan) => setCurrent((previous) => ({ plan, key: (previous?.key ?? 0) + 1 })),
    [],
  );
  return (
    <TxContext value={review}>
      {children}
      {current && <TxDialog key={current.key} plan={current.plan} onClose={() => setCurrent(null)} />}
    </TxContext>
  );
}

const withErrors = (abi: TxStep["abi"]) => [...abi, ...ALL_ERRORS] as Abi;

function TxDialog({ plan: initialPlan, onClose }: { plan: TxPlan; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState(initialPlan);
  const titleId = useId();
  const [status, setStatus] = useState<Status>({ kind: "review" });
  const [fee, setFee] = useState<string | null>(null);
  const wagmi = useConfig();
  const config = useAppConfig();
  const api = useApi();
  const queryClient = useQueryClient();
  const { address, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();

  const wrongNetwork = Boolean(address) && chainId !== config.chainId;
  const busy = status.kind === "wallet" || status.kind === "mining" || status.kind === "syncing";

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  /** The same plan when the contract still holds the amount shown, otherwise a plan with the current amount. */
  const withCurrentAmount = useCallback(
    async (shown: TxPlan): Promise<TxPlan> => {
      if (!shown.live) return shown;
      const { address, abi, functionName, args, amount, replan } = shown.live;
      const current = (await readContract(wagmi, {
        address,
        abi: abi as Abi,
        functionName,
        args,
        chainId: config.chainId,
      })) as bigint;
      // Nothing left: the simulation before signing says so in plain words.
      return current === amount || current === 0n ? shown : replan(current);
    },
    [config.chainId, wagmi],
  );

  // The page behind the dialog can be a few seconds old.
  useEffect(() => {
    let active = true;
    withCurrentAmount(initialPlan).then(
      (current) => active && setPlan(current),
      () => {
        // Read again before signing, where a failure is shown.
      },
    );
    return () => {
      active = false;
    };
  }, [initialPlan, withCurrentAmount]);

  // A rough network fee for the first step. Later steps cannot be estimated before the first is mined.
  useEffect(() => {
    if (!address || wrongNetwork) return;
    let active = true;
    const step = plan.steps[0]!;
    Promise.all([
      estimateGas(wagmi, {
        account: address,
        chainId: config.chainId,
        to: step.address,
        value: step.value,
        data: encodeFunctionData({ abi: step.abi as Abi, functionName: step.functionName, args: step.args }),
      }),
      estimateFeesPerGas(wagmi, { chainId: config.chainId }),
    ]).then(
      ([gas, fees]) => active && setFee(formatAmount(gas * (fees.maxFeePerGas ?? 0n), 18, 6)),
      () => {
        // The simulation before signing explains the reason, so a failed estimate is not shown.
      },
    );
    return () => {
      active = false;
    };
  }, [address, config.chainId, plan, wagmi, wrongNetwork]);

  async function run(from: number) {
    let index = from;
    try {
      const current = await withCurrentAmount(plan);
      if (current !== plan) {
        setPlan(current);
        setStatus({ kind: "review", changed: true });
        return;
      }
      let receipt: TransactionReceipt | undefined;
      for (; index < plan.steps.length; index++) {
        const step = plan.steps[index]!;
        setStatus({ kind: "wallet", step: index });
        const { request } = await simulateContract(wagmi, {
          account: address,
          chainId: config.chainId,
          address: step.address,
          abi: withErrors(step.abi),
          functionName: step.functionName,
          args: step.args,
          value: step.value,
          gas: step.gas,
        } as Parameters<typeof simulateContract>[1]);
        const hash = await writeContract(wagmi, request);
        setStatus({ kind: "mining", step: index, hash });
        receipt = await waitForTransactionReceipt(wagmi, { hash, chainId: config.chainId });
      }
      if (!receipt) return;
      setStatus({ kind: "syncing" });
      await api.waitForBlock(receipt.blockNumber);
      await queryClient.invalidateQueries();
      const link = plan.onSuccess?.(receipt);
      setStatus({ kind: "success", hash: receipt.transactionHash, link: link ?? undefined });
    } catch (error) {
      setStatus({ kind: "error", step: index, message: readableError(error) });
    }
  }

  const stepNumber =
    status.kind === "wallet" || status.kind === "mining" || status.kind === "error" ? status.step : 0;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A running transaction continues in the wallet, so the dialog must not hide it.
        if (busy) event.preventDefault();
      }}
      onClose={(event) => {
        // The event arrives late. In development React runs effects twice (open, close, open), so the event of
        // the first round arrives when the dialog is open again.
        if (!event.currentTarget.open) onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="p-6 sm:p-7">
        <h2 id={titleId} className="text-2xl font-bold">
          {status.kind === "success" ? "Done" : plan.title}
        </h2>

        {status.kind === "success" ? (
          <p className="mt-3">{plan.success}</p>
        ) : (
          <>
            <ul className="mt-4 space-y-2">
              {plan.effects.map((effect) => (
                <li key={effect} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[0.6em] h-0.5 w-3 shrink-0 bg-ink" />
                  <span>{effect}</span>
                </li>
              ))}
            </ul>

            <section aria-label="Money that moves" className="mt-5 rounded-md bg-sunken p-4">
              <h3 className="font-sans text-sm font-semibold">Money that moves</h3>
              {plan.moves.length === 0 && <p className="mt-1">None. You only pay the network fee.</p>}
              {plan.moves.map((move) => (
                <div key={`${move.from}-${move.to}-${move.amount}`} className="mt-2">
                  <p className="font-display text-2xl font-bold tabular-nums">{move.amount}</p>
                  <p className="text-sm text-muted">
                    from {move.from} to {move.to}
                  </p>
                </div>
              ))}
              <p className="mt-3 border-t pt-2 text-sm text-muted">
                Network fee: {fee ? `about ${fee} ETH` : "shown by your wallet"}
                {plan.steps.length > 1 && " for the first step"}
              </p>
            </section>

            {plan.warning && status.kind === "review" && (
              <p className="mt-4 border-l-4 border-submitted pl-3 text-sm">{plan.warning}</p>
            )}

            {plan.steps.length > 1 && (
              <ol className="mt-4 space-y-1 text-sm">
                {plan.steps.map((step, index) => {
                  const done = status.kind === "syncing" || (status.kind !== "review" && index < stepNumber);
                  return (
                    <li key={step.label} aria-current={busy && index === stepNumber ? "step" : undefined}>
                      <span className="inline-block w-5 tabular-nums">{done ? "✓" : `${index + 1}.`}</span>
                      {step.label}
                      {done && <span className="sr-only"> (done)</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        )}

        <div aria-live="polite" className="mt-4 min-h-6">
          {status.kind === "review" && status.changed && (
            <p className="border-l-4 border-submitted pl-3">
              The amount changed while this window was open. Check the new amount, then confirm again.
            </p>
          )}
          {status.kind === "wallet" && (
            <Progress>Confirm in your wallet: {plan.steps[status.step]?.label}</Progress>
          )}
          {status.kind === "mining" && <Progress>Sent. Waiting for the network to confirm it.</Progress>}
          {status.kind === "syncing" && <Progress>Confirmed. Updating the page.</Progress>}
          {status.kind === "error" && (
            <p role="alert" className="border-l-4 border-disputed pl-3">
              <strong className="block">That did not go through</strong>
              {status.message}
            </p>
          )}
          {status.kind === "success" && (
            <p className="font-mono text-xs break-all text-muted">Transaction {status.hash}</p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-3">
          {status.kind === "success" ? (
            <>
              <Button variant={status.link ? "secondary" : "primary"} onClick={() => ref.current?.close()}>
                Close
              </Button>
              {status.link && (
                <Link
                  href={status.link.href}
                  onClick={() => ref.current?.close()}
                  className="inline-flex min-h-11 items-center rounded-md bg-accent px-5 font-semibold text-accent-ink hover:bg-accent-strong"
                >
                  {status.link.label}
                </Link>
              )}
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => ref.current?.close()}>
                {status.kind === "error" ? "Close" : "Go back"}
              </Button>
              {!address ? (
                <Button
                  onClick={() => {
                    ref.current?.close();
                    openConnectModal?.();
                  }}
                >
                  Connect wallet first
                </Button>
              ) : wrongNetwork ? (
                <Button disabled={switching} onClick={() => switchChain({ chainId: config.chainId })}>
                  Switch network first
                </Button>
              ) : (
                <Button disabled={busy} onClick={() => run(status.kind === "error" ? status.step : 0)}>
                  {busy ? "Working…" : status.kind === "error" ? "Try again" : plan.confirmLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

function Progress({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="size-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-link"
      />
      <span>{children}</span>
    </p>
  );
}

/** Keeps a plan builder stable for lists of buttons. */
export function TxButton({
  plan,
  children,
  ...props
}: { plan: () => TxPlan; children: ReactNode } & Omit<Parameters<typeof Button>[0], "onClick">) {
  const review = useTx();
  const handler = useMemo(() => () => review(plan()), [plan, review]);
  return (
    <Button {...props} onClick={handler}>
      {children}
    </Button>
  );
}
