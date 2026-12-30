import type { JOB_CATEGORIES } from "@trustlance/indexer/types";

export type JobTemplate = {
  name: string;
  category: (typeof JOB_CATEGORIES)[number];
  description: string;
  skills: string;
  /** `share` is the part of the budget in percent, `days` the deadline counted from today. */
  milestones: { title: string; share: number; days: number }[];
};

/** Starting points for the job form. Square brackets mark what the client has to fill in. */
export const TEMPLATES: JobTemplate[] = [
  {
    name: "Website",
    category: "Development",
    description:
      "A website for [business] with these pages: [pages].\n\nIt is finished when every page works on phones and computers, loads without errors, and the source code is handed over.",
    skills: "Web design, Next.js, CSS",
    milestones: [
      { title: "Approved design", share: 30, days: 10 },
      { title: "Working pages on a preview link", share: 45, days: 24 },
      { title: "Final version and source code", share: 25, days: 31 },
    ],
  },
  {
    name: "Logo",
    category: "Design",
    description:
      "A logo for [name], a [what it does].\n\nIt is finished when I have SVG and PNG files in colour, black and white, and the logo is readable at 16 pixels.",
    skills: "Logo, Branding, SVG",
    milestones: [
      { title: "Three first ideas", share: 40, days: 7 },
      { title: "Final logo files", share: 60, days: 14 },
    ],
  },
  {
    name: "Articles",
    category: "Writing",
    description:
      "[Number] articles about [topic] for [readers], about [number] words each.\n\nThey are finished when the facts have sources and the text passes a plagiarism check.",
    skills: "Writing, Research",
    milestones: [
      { title: "Outline and first article", share: 30, days: 7 },
      { title: "Remaining articles", share: 70, days: 21 },
    ],
  },
  {
    name: "Video",
    category: "Video",
    description:
      "Edit a video of about [minutes] minutes from raw material that I provide: [link].\n\nIt is finished when the export is 1080p, the sound is even, and captions are included.",
    skills: "Video editing, Captions",
    milestones: [
      { title: "Rough cut", share: 50, days: 7 },
      { title: "Final cut with captions", share: 50, days: 14 },
    ],
  },
  {
    name: "Contract tests",
    category: "Development",
    description:
      "Unit, fuzz and invariant tests for the contracts in [repository].\n\nIt is finished when line coverage is at least 95% and every finding is described in a short report.",
    skills: "Solidity, Foundry, Testing",
    milestones: [
      { title: "Test plan with invariants", share: 25, days: 7 },
      { title: "Test suite", share: 50, days: 21 },
      { title: "Report of findings", share: 25, days: 25 },
    ],
  },
];

/**
 * Divides `total` by weight. Every part is rounded down to `step`, and the last one gets what is left, so the
 * parts always add up to the total.
 */
export function splitBudget(total: bigint, weights: number[], step: bigint): bigint[] {
  const sum = BigInt(weights.reduce((all, weight) => all + weight, 0));
  let rest = total;
  return weights.map((weight, index) => {
    if (index === weights.length - 1) return rest;
    const part = ((total * BigInt(weight)) / sum / step) * step;
    rest -= part;
    return part;
  });
}
