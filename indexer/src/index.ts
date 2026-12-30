import { type Context, ponder } from "ponder:registry";
import {
  activity,
  application,
  dispute,
  evidence,
  job,
  juror,
  juryDuty,
  milestone,
  profile,
  rating,
} from "ponder:schema";
import { type Address, zeroAddress } from "viem";
import { parseMetadata } from "./metadata";
import type { ActivityType } from "./api/types";

type Db = Context["db"];
type EscrowEvent = {
  id: string;
  log: { address: Address };
  block: { timestamp: bigint };
  transaction: { hash: `0x${string}`; from: Address };
};

const orNull = (address: Address) => (address === zeroAddress ? null : address);

const RULINGS = ["None", "ClientWins", "FreelancerWins", "Split"] as const;
const VOTES = ["None", "Client", "Freelancer"] as const;

async function log(
  db: Db,
  event: EscrowEvent,
  type: ActivityType,
  extra: { actor?: Address; position?: bigint; detail?: string; jobId?: Address } = {},
) {
  await db.insert(activity).values({
    id: event.id,
    jobId: extra.jobId ?? event.log.address,
    type,
    actor: extra.actor ?? null,
    position: extra.position === undefined ? null : Number(extra.position),
    detail: extra.detail ?? null,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
}

const milestoneKey = (event: EscrowEvent, position: bigint) => ({
  jobId: event.log.address,
  position: Number(position),
});

// ------------------------------------------------------------------- factory

ponder.on("EscrowFactory:JobCreated", async ({ event, context }) => {
  const { escrow, client, freelancer, token, total, jobId } = event.args;
  const meta = parseMetadata(event.args.metadata);
  await context.db.insert(job).values({
    id: escrow,
    jobNumber: Number(jobId),
    client,
    freelancer: orNull(freelancer),
    token: orNull(token),
    total,
    feeBps: 0,
    reviewPeriod: 0,
    accepted: false,
    closed: false,
    completed: false,
    cancelled: false,
    title: meta.title,
    description: meta.description,
    category: meta.category,
    skills: meta.skills,
    milestoneTitles: meta.milestones,
    demo: meta.demo,
    applicantCount: 0,
    disputedCount: 0,
    createdAt: event.block.timestamp,
    txHash: event.transaction.hash,
  });
  await log(context.db, event, "JobCreated", { actor: client, jobId: escrow });
});

ponder.on("EscrowFactory:JobTerms", async ({ event, context }) => {
  const { escrow, feeBps, reviewPeriod, amounts, deadlines } = event.args;
  const row = await context.db.update(job, { id: escrow }).set({ feeBps, reviewPeriod });
  await context.db.insert(milestone).values(
    amounts.map((amount, position) => ({
      jobId: escrow,
      position,
      title: row.milestoneTitles[position] || `Milestone ${position + 1}`,
      amount,
      deadline: deadlines[position]!,
      state: "Funded" as const,
    })),
  );
});

// -------------------------------------------------------------------- escrow

/** When and in which transaction the money of a milestone was released. */
const settled = (event: EscrowEvent) => ({
  settledAt: event.block.timestamp,
  settledTx: event.transaction.hash,
});

ponder.on("Escrow:Applied", async ({ event, context }) => {
  const { applicant, message } = event.args;
  await context.db.insert(application).values({
    jobId: event.log.address,
    applicant,
    message,
    createdAt: event.block.timestamp,
  });
  await context.db
    .update(job, { id: event.log.address })
    .set((row) => ({ applicantCount: row.applicantCount + 1 }));
  await log(context.db, event, "Applied", { actor: applicant });
});

ponder.on("Escrow:FreelancerInvited", async ({ event, context }) => {
  const freelancer = orNull(event.args.freelancer);
  await context.db.update(job, { id: event.log.address }).set({ freelancer });
  await log(context.db, event, freelancer ? "FreelancerInvited" : "InvitationWithdrawn", {
    actor: freelancer ?? undefined,
  });
});

ponder.on("Escrow:JobAccepted", async ({ event, context }) => {
  await context.db.update(job, { id: event.log.address }).set({ accepted: true });
  await log(context.db, event, "JobAccepted", { actor: event.args.freelancer });
});

ponder.on("Escrow:JobCancelled", async ({ event, context }) => {
  await context.db.update(job, { id: event.log.address }).set({ cancelled: true });
  await log(context.db, event, "JobCancelled");
});

ponder.on("Escrow:WorkSubmitted", async ({ event, context }) => {
  const { milestoneId, workLink, contentHash, reviewEndsAt } = event.args;
  await context.db.update(milestone, milestoneKey(event, milestoneId)).set({
    state: "Submitted",
    workLink,
    contentHash,
    reviewEndsAt,
    submittedAt: event.block.timestamp,
  });
  await log(context.db, event, "WorkSubmitted", { position: milestoneId, detail: workLink });
});

ponder.on("Escrow:MilestoneApproved", async ({ event, context }) => {
  const { milestoneId, afterTimeout } = event.args;
  const { feeBps } = (await context.db.find(job, { id: event.log.address }))!;
  await context.db.update(milestone, milestoneKey(event, milestoneId)).set((row) => ({
    state: "Approved",
    toClient: 0n,
    // Same rounding as Escrow._release.
    toFreelancer: row.amount - (row.amount * BigInt(feeBps)) / 10_000n,
    ...settled(event),
  }));
  await log(context.db, event, afterTimeout ? "MilestoneClaimed" : "MilestoneApproved", {
    position: milestoneId,
  });
});

ponder.on("Escrow:DeadlineExtended", async ({ event, context }) => {
  const { milestoneId, deadline } = event.args;
  await context.db.update(milestone, milestoneKey(event, milestoneId)).set({ deadline });
  await log(context.db, event, "DeadlineExtended", { position: milestoneId, detail: deadline.toString() });
});

ponder.on("Escrow:MilestoneRefunded", async ({ event, context }) => {
  const { milestoneId } = event.args;
  await context.db.update(milestone, milestoneKey(event, milestoneId)).set((row) => ({
    state: "Refunded",
    toClient: row.amount,
    toFreelancer: 0n,
    ...settled(event),
  }));
  await log(context.db, event, "MilestoneRefunded", { position: milestoneId });
});

ponder.on("Escrow:DisputeOpened", async ({ event, context }) => {
  const { milestoneId, disputeId, reason } = event.args;
  await context.db
    .update(milestone, milestoneKey(event, milestoneId))
    .set({ state: "Disputed", disputeId: Number(disputeId) });
  await context.db.update(dispute, { id: Number(disputeId) }).set({ reason });
  await context.db
    .update(job, { id: event.log.address })
    .set((row) => ({ disputedCount: row.disputedCount + 1 }));
  await log(context.db, event, "DisputeOpened", { position: milestoneId, detail: reason });
});

ponder.on("Escrow:EvidenceSubmitted", async ({ event, context }) => {
  const { milestoneId, party, evidence: text } = event.args;
  await context.db.insert(evidence).values({
    id: event.id,
    jobId: event.log.address,
    position: Number(milestoneId),
    party,
    text,
    timestamp: event.block.timestamp,
  });
  await log(context.db, event, "EvidenceSubmitted", { actor: party, position: milestoneId });
});

ponder.on("Escrow:MilestoneResolved", async ({ event, context }) => {
  const { milestoneId, toClient, toFreelancer, byCourt } = event.args;
  await context.db
    .update(milestone, milestoneKey(event, milestoneId))
    .set({ state: "Resolved", toClient, toFreelancer, ...settled(event) });
  if (byCourt) {
    await context.db
      .update(job, { id: event.log.address })
      .set((row) => ({ disputedCount: row.disputedCount - 1 }));
  }
  await log(context.db, event, byCourt ? "ResolvedByCourt" : "ResolvedByAgreement", {
    position: milestoneId,
  });
});

ponder.on("Escrow:SettlementProposed", async ({ event, context }) => {
  await log(context.db, event, "SettlementProposed", {
    actor: event.args.proposer,
    detail: event.args.freelancerBps.toString(),
  });
});

ponder.on("Escrow:SettlementAccepted", async ({ event, context }) => {
  await log(context.db, event, "SettlementAccepted", {
    actor: event.args.acceptedBy,
    detail: event.args.freelancerBps.toString(),
  });
});

ponder.on("Escrow:Withdrawn", async ({ event, context }) => {
  await log(context.db, event, "Withdrawn", {
    actor: event.args.account,
    detail: event.args.amount.toString(),
  });
});

ponder.on("Escrow:JobClosed", async ({ event, context }) => {
  await context.db
    .update(job, { id: event.log.address })
    .set({ closed: true, completed: event.args.completed });
});

// --------------------------------------------------------------------- court

ponder.on("DisputeCourt:DisputeCreated", async ({ event, context }) => {
  const { disputeId, escrow, milestoneId, client, freelancer } = event.args;
  await context.db.insert(dispute).values({
    id: Number(disputeId),
    jobId: escrow,
    position: Number(milestoneId),
    client,
    freelancer,
    phase: "Drawing",
    ruling: "None",
    reason: "",
    createdAt: event.block.timestamp,
    votesClient: 0,
    votesFreelancer: 0,
  });
});

ponder.on("DisputeCourt:DrawRequested", async ({ event, context }) => {
  await context.db
    .update(dispute, { id: Number(event.args.disputeId) })
    .set({ requestId: event.args.requestId });
});

ponder.on("DisputeCourt:DrawFailed", async ({ event, context }) => {
  await context.db.update(dispute, { id: Number(event.args.disputeId) }).set({ requestId: null });
});

ponder.on("DisputeCourt:JurorsDrawn", async ({ event, context }) => {
  const { jurors, commitEndsAt, revealEndsAt } = event.args;
  const disputeId = Number(event.args.disputeId);
  const row = await context.db
    .update(dispute, { id: disputeId })
    .set({ phase: "Voting", requestId: null, commitEndsAt, revealEndsAt });
  await context.db.insert(juryDuty).values(
    jurors.map((address) => ({
      disputeId,
      juror: address,
      committed: false,
      slashed: 0n,
      ethReward: 0n,
      stakeReward: 0n,
    })),
  );
  await log(context.db, event, "JurorsDrawn", { jobId: row.jobId, position: BigInt(row.position) });
});

ponder.on("DisputeCourt:VoteCommitted", async ({ event, context }) => {
  await context.db
    .update(juryDuty, { disputeId: Number(event.args.disputeId), juror: event.args.juror })
    .set({ committed: true });
});

ponder.on("DisputeCourt:RevealStarted", async ({ event, context }) => {
  await context.db.update(dispute, { id: Number(event.args.disputeId) }).set({
    commitEndsAt: event.block.timestamp,
    revealEndsAt: event.args.revealEndsAt,
  });
});

ponder.on("DisputeCourt:VoteRevealed", async ({ event, context }) => {
  const vote = VOTES[event.args.vote] ?? "None";
  const disputeId = Number(event.args.disputeId);
  await context.db.update(juryDuty, { disputeId, juror: event.args.juror }).set({ vote });
  await context.db.update(dispute, { id: disputeId }).set((row) => ({
    votesClient: row.votesClient + (vote === "Client" ? 1 : 0),
    votesFreelancer: row.votesFreelancer + (vote === "Freelancer" ? 1 : 0),
  }));
});

ponder.on("DisputeCourt:JurorSlashed", async ({ event, context }) => {
  const { juror: address, amount } = event.args;
  await context.db
    .update(juryDuty, { disputeId: Number(event.args.disputeId), juror: address })
    .set({ slashed: amount });
  await context.db.update(juror, { id: address }).set((row) => ({ staked: row.staked - amount }));
});

ponder.on("DisputeCourt:JurorRewarded", async ({ event, context }) => {
  const { juror: address, ethAmount, stakeAmount } = event.args;
  await context.db
    .update(juryDuty, { disputeId: Number(event.args.disputeId), juror: address })
    .set({ ethReward: ethAmount, stakeReward: stakeAmount });
  await context.db.update(juror, { id: address }).set((row) => ({ staked: row.staked + stakeAmount }));
});

ponder.on("DisputeCourt:DisputeResolved", async ({ event, context }) => {
  await context.db.update(dispute, { id: Number(event.args.disputeId) }).set({
    phase: "Resolved",
    requestId: null,
    ruling: RULINGS[event.args.ruling] ?? "None",
    resolvedAt: event.block.timestamp,
  });
});

ponder.on("DisputeCourt:Staked", async ({ event, context }) => {
  const staked = event.args.totalStaked;
  await context.db.insert(juror).values({ id: event.args.juror, staked }).onConflictDoUpdate({ staked });
});

ponder.on("DisputeCourt:Unstaked", async ({ event, context }) => {
  await context.db.update(juror, { id: event.args.juror }).set({ staked: event.args.totalStaked });
});

// ---------------------------------------------------------------- reputation

const emptyProfile = { jobsAsClient: 0, jobsAsFreelancer: 0, ratingCount: 0, ratingSum: 0 };

ponder.on("Reputation:JobCompleted", async ({ event, context }) => {
  const { client, freelancer, escrow } = event.args;
  await context.db
    .insert(profile)
    .values({ ...emptyProfile, id: client, jobsAsClient: 1 })
    .onConflictDoUpdate((row) => ({ jobsAsClient: row.jobsAsClient + 1 }));
  await context.db
    .insert(profile)
    .values({ ...emptyProfile, id: freelancer, jobsAsFreelancer: 1 })
    .onConflictDoUpdate((row) => ({ jobsAsFreelancer: row.jobsAsFreelancer + 1 }));
  await log(context.db, event, "JobCompleted", { jobId: escrow });
});

ponder.on("Reputation:Rated", async ({ event, context }) => {
  const { escrow, rater, ratee, stars, comment } = event.args;
  await context.db
    .insert(rating)
    .values({ jobId: escrow, rater, ratee, stars, comment, timestamp: event.block.timestamp });
  await context.db
    .update(profile, { id: ratee })
    .set((row) => ({ ratingCount: row.ratingCount + 1, ratingSum: row.ratingSum + stars }));
  await log(context.db, event, "Rated", { jobId: escrow, actor: rater, detail: stars.toString() });
});
