"use client";

import { useState } from "react";
import type { Address } from "viem";
import {
  acceptSettlementPlan,
  proposeSettlementPlan,
  settlementTotals,
  withdrawSettlementPlan,
} from "@/lib/actions";
import { percent, sameAddress } from "@/lib/format";
import { type EscrowState, money, type Token } from "@/lib/hooks";
import { useAccount } from "wagmi";
import type { Role } from "./job-view";
import { TxButton } from "./tx";
import { Button, Panel } from "./ui";

export function SettlementPanel({
  escrow,
  offer,
  role,
  openAmounts,
  feeBps,
  token,
}: {
  escrow: Address;
  offer: EscrowState["offer"];
  role: Role;
  openAmounts: bigint[];
  feeBps: number;
  token: Token;
}) {
  const { address: me } = useAccount();
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState(50);
  if (role === "visitor" || openAmounts.length === 0) return null;

  const describe = (bps: number) => {
    const totals = settlementTotals(openAmounts, bps, feeBps);
    return `The freelancer gets ${money(totals.toFreelancer, token)} and the client ${money(totals.toClient, token)}.`;
  };
  const mine = offer && sameAddress(offer.proposer, me);

  return (
    <Panel title="Settle together">
      {offer ? (
        <div className="rounded-md bg-sunken p-4">
          <p className="font-semibold">
            {mine ? "Your offer: " : "You have an offer: "}
            {offer.freelancerBps === 0
              ? "cancel with a full refund"
              : `${percent(offer.freelancerBps)} for the freelancer`}
          </p>
          <p className="mt-1">{describe(offer.freelancerBps)}</p>
          <div className="mt-3">
            {mine ? (
              <TxButton variant="secondary" plan={() => withdrawSettlementPlan(escrow)}>
                Withdraw offer
              </TxButton>
            ) : (
              <TxButton plan={() => acceptSettlementPlan(escrow, offer, openAmounts, feeBps, token)}>
                Accept offer
              </TxButton>
            )}
          </div>
        </div>
      ) : (
        <p className="text-muted">
          End the job early or split the open milestones. It is free, and it only happens if both of you
          agree.
        </p>
      )}
      <Button variant="quiet" className="mt-3 -ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>
        {offer ? "Make a different offer" : "Make an offer"}
      </Button>
      {open && (
        <div className="mt-3 space-y-4">
          <label className="block">
            <span className="mb-1.5 flex justify-between font-semibold">
              Freelancer&apos;s share <span className="tabular-nums">{share}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={share}
              onChange={(event) => setShare(Number(event.target.value))}
              className="w-full accent-ink"
            />
          </label>
          <p>
            {share === 0 ? "Cancel the open milestones with a full refund. " : ""}
            {describe(share * 100)}
          </p>
          <TxButton variant="secondary" plan={() => proposeSettlementPlan(escrow, share * 100)}>
            Offer {share}%
          </TxButton>
        </div>
      )}
    </Panel>
  );
}
