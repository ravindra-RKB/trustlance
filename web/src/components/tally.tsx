import type { CSSProperties } from "react";
import type { MilestoneDto, MilestoneState } from "@trustlance/indexer/types";
import { STATE_INFO } from "@/lib/milestones";

export const toneOf = (state: MilestoneState) => state.toLowerCase();

/** "3 milestones: 1 paid, 2 funded" */
export function tallySummary(milestones: Pick<MilestoneDto, "state">[]) {
  const counts = new Map<string, number>();
  for (const { state } of milestones) {
    const label = STATE_INFO[state].label.toLowerCase();
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, count]) => `${count} ${label}`).join(", ");
  return `${milestones.length} ${milestones.length === 1 ? "milestone" : "milestones"}: ${parts}`;
}

/** Flex values by share of the total, so they work for tokens with any number of decimals. */
export function tallyWidths(milestones: Pick<MilestoneDto, "amount">[]) {
  const total = milestones.reduce((sum, { amount }) => sum + BigInt(amount), 0n) || 1n;
  return milestones.map(({ amount }) => `${Number((BigInt(amount) * 1000n) / total) + 1} 1 0`);
}

/**
 * A tally stick: the medieval receipt that was split between two parties, so neither could cheat. One notch
 * per milestone, as wide as its share of the payment. The state shows as a colour and as a pattern.
 */
export function Tally({
  milestones,
  className = "h-6",
}: {
  milestones: Pick<MilestoneDto, "state" | "amount">[];
  className?: string;
}) {
  const widths = tallyWidths(milestones);
  return (
    <div role="img" aria-label={tallySummary(milestones)} className={`tally ${className}`}>
      {milestones.map((milestone, index) => (
        <span
          key={index}
          className="tally-part"
          data-state={milestone.state}
          style={
            {
              "--tone": `var(--${toneOf(milestone.state)})`,
              flex: widths[index],
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
