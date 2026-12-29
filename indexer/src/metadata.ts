/**
 * Job metadata is written by users and only its size is checked on-chain, so every field is treated as
 * untrusted: wrong types become defaults and long values are cut.
 */
export type JobMetadata = {
  title: string;
  description: string;
  category: string;
  skills: string[];
  milestones: string[];
  demo: boolean;
};

export const CATEGORIES = ["Design", "Development", "Writing", "Marketing", "Video", "Other"] as const;

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.replaceAll("\u0000", "").trim().slice(0, max) : "";

const list = (value: unknown, count: number, max: number) =>
  Array.isArray(value) ? value.slice(0, count).map((item) => text(item, max)) : [];

export function parseMetadata(raw: string): JobMetadata {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // Not JSON: fall through to the defaults.
  }
  const category = text(data.category, 40);
  return {
    title: text(data.title, 120) || "Untitled job",
    description: text(data.description, 5000),
    category: (CATEGORIES as readonly string[]).includes(category) ? category : "Other",
    skills: list(data.skills, 10, 40).filter(Boolean),
    milestones: list(data.milestones, 20, 120),
    demo: data.demo === true,
  };
}
