import type { JobSummary } from "@trustlance/indexer/types";
import { formatUnits } from "viem";

/** Saves text as a file. Everything stays in the browser. */
export function saveFile(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Job titles come from other people. A cell that starts like a formula would run in a spreadsheet. */
function cell(value: string | number) {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const toCsv = (rows: (string | number)[][]) =>
  // The byte order mark tells Excel that the file is UTF-8.
  `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

/** One line per finished milestone, with exact amounts. */
export function paymentRows(
  jobs: JobSummary[],
  tokenOf: (address: string | null) => { symbol: string; decimals: number },
) {
  const rows: (string | number)[][] = [
    [
      "Date (UTC)",
      "Job",
      "Milestone",
      "Result",
      "Currency",
      "Amount",
      "Fee",
      "To freelancer",
      "To client",
    ].concat("Client", "Freelancer", "Escrow contract", "Transaction"),
  ];
  for (const job of jobs) {
    const { symbol, decimals } = tokenOf(job.token);
    const exact = (value: bigint) => formatUnits(value, decimals);
    for (const milestone of job.milestones) {
      if (!milestone.settledAt || milestone.toClient === null || milestone.toFreelancer === null) continue;
      const [amount, toClient, toFreelancer] = [
        BigInt(milestone.amount),
        BigInt(milestone.toClient),
        BigInt(milestone.toFreelancer),
      ];
      rows.push([
        new Date(Number(milestone.settledAt) * 1000).toISOString().slice(0, 19).replace("T", " "),
        job.title,
        milestone.title,
        milestone.state,
        symbol,
        exact(amount),
        exact(amount - toClient - toFreelancer),
        exact(toFreelancer),
        exact(toClient),
        job.client,
        job.freelancer ?? "",
        job.id,
        milestone.settledTx ?? "",
      ]);
    }
  }
  return rows;
}

const icsDate = (seconds: number) =>
  new Date(seconds * 1000).toISOString().replace(/[-:]/g, "").replace(".000", "");
const icsText = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** RFC 5545 allows 75 bytes per line. Longer lines continue on the next one after a space. */
function fold(line: string) {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let part = "";
  for (const char of line) {
    if (encoder.encode(part + char).length > 74) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  return [...parts, part].join("\r\n ");
}

/** Calendar entries for every deadline that is still ahead, each with a reminder one day before. */
export function deadlineCalendar(job: JobSummary, url: string, now: number) {
  const events = job.milestones
    .filter(({ state, deadline }) => state === "Funded" && Number(deadline) > now)
    .flatMap((milestone) => [
      "BEGIN:VEVENT",
      `UID:${job.id}-${milestone.position}-${milestone.deadline}@trustlance`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(Number(milestone.deadline))}`,
      `SUMMARY:${icsText(`Deadline: ${milestone.title} (${job.title})`)}`,
      `DESCRIPTION:${icsText("Hand in the work before this time. After it, the client can take the money for this milestone back.")}`,
      `URL:${url}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`Tomorrow: ${milestone.title}`)}`,
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT",
    ]);
  if (events.length === 0) return null;
  return `${[
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TrustLance//Deadlines//EN",
    ...events,
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")}\r\n`;
}
