"use client";

import { useState } from "react";
import { type Address, getAddress, isAddress } from "viem";
import { withdrawPlan } from "@/lib/actions";
import { sameAddress } from "@/lib/format";
import { money, type Token } from "@/lib/hooks";
import { useTx } from "./tx";
import { Button, Field, Panel } from "./ui";

export function WithdrawPanel({
  escrow,
  amount,
  token,
  me,
}: {
  escrow: Address;
  amount: bigint;
  token: Token;
  me: Address;
}) {
  const review = useTx();
  const [other, setOther] = useState(false);
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const recipient = other ? to.trim() : me;
    if (!isAddress(recipient, { strict: true })) setError("This is not a valid address.");
    else if (sameAddress(recipient, escrow)) setError("The escrow cannot pay itself. Use a wallet address.");
    else {
      setError(null);
      review(withdrawPlan(escrow, amount, token, getAddress(recipient), me));
    }
  }

  return (
    <Panel title="Ready to withdraw" className="border-2 border-ink">
      <p className="font-display text-3xl font-bold tabular-nums">{money(amount, token)}</p>
      <p className="mt-1 text-muted">This money is yours. It waits here until you collect it.</p>
      {other && (
        <div className="mt-4">
          <Field label="Send to" error={error}>
            {(props) => (
              <input
                {...props}
                className="field font-mono text-sm"
                placeholder="0x…"
                autoComplete="off"
                spellCheck={false}
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            )}
          </Field>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <Button onClick={submit}>Withdraw</Button>
        <Button
          variant="quiet"
          onClick={() => {
            setOther(!other);
            setError(null);
          }}
        >
          {other ? "Use my wallet" : "Use another address"}
        </Button>
      </div>
    </Panel>
  );
}
