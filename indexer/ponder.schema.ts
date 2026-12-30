import type { ActivityType } from "./src/api/types";
import { index, onchainEnum, onchainTable, primaryKey } from "ponder";

export const milestoneState = onchainEnum("milestone_state", [
  "Funded",
  "Submitted",
  "Approved",
  "Disputed",
  "Resolved",
  "Refunded",
]);

export const disputePhase = onchainEnum("dispute_phase", ["Drawing", "Voting", "Resolved"]);

export const ruling = onchainEnum("ruling", ["None", "ClientWins", "FreelancerWins", "Split"]);

export const job = onchainTable(
  "job",
  (t) => ({
    /** Escrow address. */
    id: t.hex().primaryKey(),
    jobNumber: t.integer().notNull(),
    client: t.hex().notNull(),
    freelancer: t.hex(),
    /** Null means ETH. */
    token: t.hex(),
    total: t.bigint().notNull(),
    feeBps: t.integer().notNull(),
    reviewPeriod: t.integer().notNull(),
    accepted: t.boolean().notNull(),
    closed: t.boolean().notNull(),
    completed: t.boolean().notNull(),
    cancelled: t.boolean().notNull(),
    title: t.text().notNull(),
    description: t.text().notNull(),
    category: t.text().notNull(),
    skills: t.text().array().notNull(),
    milestoneTitles: t.text().array().notNull(),
    /** True for jobs created by the local seed script. */
    demo: t.boolean().notNull(),
    applicantCount: t.integer().notNull(),
    disputedCount: t.integer().notNull(),
    createdAt: t.bigint().notNull(),
    txHash: t.hex().notNull(),
  }),
  (table) => ({
    clientIdx: index().on(table.client),
    freelancerIdx: index().on(table.freelancer),
    createdIdx: index().on(table.createdAt),
  }),
);

export const milestone = onchainTable(
  "milestone",
  (t) => ({
    jobId: t.hex().notNull(),
    position: t.integer().notNull(),
    title: t.text().notNull(),
    amount: t.bigint().notNull(),
    deadline: t.bigint().notNull(),
    state: milestoneState().notNull(),
    workLink: t.text(),
    contentHash: t.hex(),
    submittedAt: t.bigint(),
    reviewEndsAt: t.bigint(),
    disputeId: t.integer(),
    /** Set together when the milestone ends. What is missing from the full amount is the platform fee. */
    toClient: t.bigint(),
    toFreelancer: t.bigint(),
    settledAt: t.bigint(),
    settledTx: t.hex(),
  }),
  (table) => ({ pk: primaryKey({ columns: [table.jobId, table.position] }) }),
);

export const application = onchainTable(
  "application",
  (t) => ({
    jobId: t.hex().notNull(),
    applicant: t.hex().notNull(),
    message: t.text().notNull(),
    createdAt: t.bigint().notNull(),
  }),
  (table) => ({
    pk: primaryKey({ columns: [table.jobId, table.applicant] }),
    applicantIdx: index().on(table.applicant),
  }),
);

/** One row per contract event, shown as the job's history. */
export const activity = onchainTable(
  "activity",
  (t) => ({
    id: t.text().primaryKey(),
    jobId: t.hex().notNull(),
    type: t.text().$type<ActivityType>().notNull(),
    actor: t.hex(),
    position: t.integer(),
    detail: t.text(),
    timestamp: t.bigint().notNull(),
    txHash: t.hex().notNull(),
  }),
  (table) => ({ jobIdx: index().on(table.jobId) }),
);

export const dispute = onchainTable(
  "dispute",
  (t) => ({
    id: t.integer().primaryKey(),
    jobId: t.hex().notNull(),
    position: t.integer().notNull(),
    client: t.hex().notNull(),
    freelancer: t.hex().notNull(),
    phase: disputePhase().notNull(),
    ruling: ruling().notNull(),
    reason: t.text().notNull(),
    /** Set while a randomness request is waiting for its answer. */
    requestId: t.bigint(),
    createdAt: t.bigint().notNull(),
    commitEndsAt: t.bigint(),
    revealEndsAt: t.bigint(),
    votesClient: t.integer().notNull(),
    votesFreelancer: t.integer().notNull(),
    resolvedAt: t.bigint(),
  }),
  (table) => ({ jobIdx: index().on(table.jobId) }),
);

export const evidence = onchainTable(
  "evidence",
  (t) => ({
    id: t.text().primaryKey(),
    jobId: t.hex().notNull(),
    position: t.integer().notNull(),
    party: t.hex().notNull(),
    text: t.text().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (table) => ({ jobIdx: index().on(table.jobId) }),
);

export const juryDuty = onchainTable(
  "jury_duty",
  (t) => ({
    disputeId: t.integer().notNull(),
    juror: t.hex().notNull(),
    committed: t.boolean().notNull(),
    /** Null until revealed. */
    vote: t.text(),
    slashed: t.bigint().notNull(),
    ethReward: t.bigint().notNull(),
    stakeReward: t.bigint().notNull(),
  }),
  (table) => ({
    pk: primaryKey({ columns: [table.disputeId, table.juror] }),
    jurorIdx: index().on(table.juror),
  }),
);

export const juror = onchainTable("juror", (t) => ({
  id: t.hex().primaryKey(),
  staked: t.bigint().notNull(),
}));

export const profile = onchainTable("profile", (t) => ({
  id: t.hex().primaryKey(),
  jobsAsClient: t.integer().notNull(),
  jobsAsFreelancer: t.integer().notNull(),
  ratingCount: t.integer().notNull(),
  ratingSum: t.integer().notNull(),
}));

export const rating = onchainTable(
  "rating",
  (t) => ({
    jobId: t.hex().notNull(),
    rater: t.hex().notNull(),
    ratee: t.hex().notNull(),
    stars: t.integer().notNull(),
    comment: t.text().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (table) => ({
    pk: primaryKey({ columns: [table.jobId, table.rater] }),
    rateeIdx: index().on(table.ratee),
  }),
);
