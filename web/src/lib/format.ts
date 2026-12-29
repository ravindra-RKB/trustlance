import { formatUnits } from "viem";

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const sameAddress = (a?: string | null, b?: string | null) =>
  Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/** Shows up to `digits` decimals, and never rounds a small amount down to a misleading zero. */
export function formatAmount(value: bigint, decimals: number, digits = 4): string {
  const exact = formatUnits(value, decimals);
  const [whole = "0", fraction = ""] = exact.split(".");
  const grouped = BigInt(whole).toLocaleString("en-US");
  const cut = fraction.slice(0, digits).replace(/0+$/, "");
  if (value > 0n && whole === "0" && !cut) return `<0.${"0".repeat(digits - 1)}1`;
  return cut ? `${grouped}.${cut}` : grouped;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export const formatDate = (seconds: number | string) => dateFormat.format(Number(seconds) * 1000);
export const formatDateTime = (seconds: number | string) => dateTimeFormat.format(Number(seconds) * 1000);

/** "2 days 4 hours", "35 minutes", "20 seconds". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const units: [string, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
    ["second", 1],
  ];
  const parts: string[] = [];
  let rest = total;
  for (const [name, size] of units) {
    const amount = Math.floor(rest / size);
    rest -= amount * size;
    if (amount > 0) parts.push(`${amount} ${name}${amount === 1 ? "" : "s"}`);
    if (parts.length === 2 || (parts.length === 1 && name !== "day" && name !== "hour")) break;
  }
  return parts.join(" ") || "0 seconds";
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export const percent = (bps: number) =>
  `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Work links come from other users, so only web links are ever turned into a clickable link. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(
      value.startsWith("ipfs://") ? value.replace("ipfs://", "https://ipfs.io/ipfs/") : value,
    );
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
