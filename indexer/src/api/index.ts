import { db } from "ponder:api";
import schema, {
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
import { Hono } from "hono";
import { and, asc, count, desc, eq, graphql, gte, ilike, inArray, isNull, or, sql } from "ponder";
import { getAddress, isAddress, type Address } from "viem";
import {
  JOB_CATEGORIES,
  JOB_STATUSES,
  type DisputeDetail,
  type DisputeListResponse,
  type DisputeSummary,
  type JobDetail,
  type JobListResponse,
  type JobStatus,
  type JobSummary,
  type MilestoneDto,
  type ProfileResponse,
  type RatingDto,
  type RulingName,
  type StatsResponse,
} from "./types";

type SQL = NonNullable<ReturnType<typeof and>>;

const app = new Hono();

app.use("/graphql", graphql({ db, schema }));

const str = (value: bigint | null) => (value === null ? null : value.toString());

/** Ponder stores addresses in lower case. */
const parseAddress = (value: string | undefined): Address | null =>
  value && isAddress(value, { strict: false }) ? (value.toLowerCase() as Address) : null;

// ---------------------------------------------------------------- conversions

type JobRow = typeof job.$inferSelect;
type MilestoneRow = typeof milestone.$inferSelect;
type DisputeRow = typeof dispute.$inferSelect;

function jobStatus(row: JobRow): JobStatus {
  if (row.closed) return row.completed ? "completed" : "cancelled";
  if (row.disputedCount > 0) return "disputed";
  if (row.accepted) return "active";
  return row.freelancer ? "invited" : "open";
}

/** SQL version of `jobStatus`, so that filtering and paging happen in the database. */
const statusFilter: Record<JobStatus, SQL | undefined> = {
  completed: and(eq(job.closed, true), eq(job.completed, true)),
  cancelled: and(eq(job.closed, true), eq(job.completed, false)),
  disputed: and(eq(job.closed, false), gte(job.disputedCount, 1)),
  active: and(eq(job.closed, false), eq(job.disputedCount, 0), eq(job.accepted, true)),
  invited: and(eq(job.closed, false), eq(job.accepted, false), sql`${job.freelancer} is not null`),
  open: and(eq(job.closed, false), eq(job.accepted, false), isNull(job.freelancer)),
};

const milestoneDto = (row: MilestoneRow): MilestoneDto => ({
  position: row.position,
  title: row.title,
  amount: row.amount.toString(),
  deadline: row.deadline.toString(),
  state: row.state,
  workLink: row.workLink,
  contentHash: row.contentHash,
  submittedAt: str(row.submittedAt),
  reviewEndsAt: str(row.reviewEndsAt),
  disputeId: row.disputeId,
  toClient: str(row.toClient),
  toFreelancer: str(row.toFreelancer),
  settledAt: str(row.settledAt),
  settledTx: row.settledTx,
});

const checksum = (address: Address | null) => (address ? getAddress(address) : null);

function jobDto(row: JobRow, milestones: MilestoneRow[]): JobSummary {
  return {
    id: getAddress(row.id),
    jobNumber: row.jobNumber,
    client: getAddress(row.client),
    freelancer: checksum(row.freelancer),
    token: checksum(row.token),
    total: row.total.toString(),
    status: jobStatus(row),
    title: row.title,
    description: row.description,
    category: row.category,
    skills: row.skills,
    demo: row.demo,
    applicantCount: row.applicantCount,
    createdAt: row.createdAt.toString(),
    milestones: milestones.map(milestoneDto),
  };
}

async function withMilestones(rows: JobRow[]): Promise<JobSummary[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const all = await db
    .select()
    .from(milestone)
    .where(inArray(milestone.jobId, ids))
    .orderBy(asc(milestone.position));
  return rows.map((row) =>
    jobDto(
      row,
      all.filter((m) => m.jobId === row.id),
    ),
  );
}

async function ratingsWhere(where: SQL): Promise<RatingDto[]> {
  const rows = await db
    .select({ rating, title: job.title })
    .from(rating)
    .innerJoin(job, eq(job.id, rating.jobId))
    .where(where)
    .orderBy(desc(rating.timestamp))
    .limit(100);
  return rows.map(({ rating: row, title }) => ({
    jobId: getAddress(row.jobId),
    jobTitle: title,
    rater: getAddress(row.rater),
    ratee: getAddress(row.ratee),
    stars: row.stars,
    comment: row.comment,
    timestamp: row.timestamp.toString(),
  }));
}

async function disputeDtos(rows: DisputeRow[]): Promise<DisputeSummary[]> {
  if (rows.length === 0) return [];
  const jobIds = [...new Set(rows.map((row) => row.jobId))];
  const [jobs, milestones, duties] = await Promise.all([
    db.select().from(job).where(inArray(job.id, jobIds)),
    db.select().from(milestone).where(inArray(milestone.jobId, jobIds)),
    db
      .select()
      .from(juryDuty)
      .where(
        inArray(
          juryDuty.disputeId,
          rows.map((row) => row.id),
        ),
      ),
  ]);
  return rows.map((row) => {
    const parent = jobs.find((j) => j.id === row.jobId)!;
    const item = milestones.find((m) => m.jobId === row.jobId && m.position === row.position)!;
    return {
      id: row.id,
      jobId: getAddress(row.jobId),
      jobTitle: parent.title,
      demo: parent.demo,
      position: row.position,
      milestoneTitle: item.title,
      amount: item.amount.toString(),
      token: checksum(parent.token),
      client: getAddress(row.client),
      freelancer: getAddress(row.freelancer),
      phase: row.phase,
      ruling: row.ruling,
      reason: row.reason,
      requestId: str(row.requestId),
      createdAt: row.createdAt.toString(),
      commitEndsAt: str(row.commitEndsAt),
      revealEndsAt: str(row.revealEndsAt),
      votesClient: row.votesClient,
      votesFreelancer: row.votesFreelancer,
      jurors: duties
        .filter((duty) => duty.disputeId === row.id)
        .map((duty) => ({
          juror: getAddress(duty.juror),
          committed: duty.committed,
          vote: duty.vote,
          slashed: duty.slashed.toString(),
          ethReward: duty.ethReward.toString(),
          stakeReward: duty.stakeReward.toString(),
        })),
    };
  });
}

async function evidenceFor(jobId: Address, position?: number) {
  const rows = await db
    .select()
    .from(evidence)
    .where(
      and(eq(evidence.jobId, jobId), position === undefined ? undefined : eq(evidence.position, position)),
    )
    .orderBy(asc(evidence.timestamp));
  return rows.map((row) => ({
    id: row.id,
    position: row.position,
    party: getAddress(row.party),
    text: row.text,
    timestamp: row.timestamp.toString(),
  }));
}

// ---------------------------------------------------------------------- jobs

const SORTS = {
  newest: desc(job.createdAt),
  oldest: asc(job.createdAt),
  highest: desc(job.total),
} as const;

/** Query: search, category, status, token (eth or an address), client, freelancer, sort, limit, offset. */
app.get("/api/jobs", async (c) => {
  const query = c.req.query();
  const filters: (SQL | undefined)[] = [];

  const search = query.search?.trim().slice(0, 100);
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    filters.push(
      or(
        ilike(job.title, pattern),
        ilike(job.description, pattern),
        sql`array_to_string(${job.skills}, ' ') ilike ${pattern}`,
      ),
    );
  }
  if ((JOB_CATEGORIES as readonly string[]).includes(query.category ?? "")) {
    filters.push(eq(job.category, query.category!));
  }
  if ((JOB_STATUSES as readonly string[]).includes(query.status ?? "")) {
    filters.push(statusFilter[query.status as JobStatus]);
  }
  if (query.token === "eth") filters.push(isNull(job.token));
  else if (query.token) {
    const token = parseAddress(query.token);
    if (!token) return c.json({ error: "Invalid token address" }, 400);
    filters.push(eq(job.token, token));
  }
  for (const role of ["client", "freelancer"] as const) {
    if (!query[role]) continue;
    const address = parseAddress(query[role]);
    if (!address) return c.json({ error: `Invalid ${role} address` }, 400);
    filters.push(eq(job[role], address));
  }

  const where = and(...filters);
  const limit = Math.min(Math.max(Number(query.limit) || 24, 1), 100);
  const offset = Math.max(Number(query.offset) || 0, 0);
  const order = SORTS[query.sort as keyof typeof SORTS] ?? SORTS.newest;

  const [rows, total] = await Promise.all([
    db.select().from(job).where(where).orderBy(order, desc(job.jobNumber)).limit(limit).offset(offset),
    db.select({ value: count() }).from(job).where(where),
  ]);
  return c.json<JobListResponse>({ items: await withMilestones(rows), total: total[0]?.value ?? 0 });
});

app.get("/api/jobs/:id", async (c) => {
  const id = parseAddress(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid job address" }, 400);
  const [row] = await db.select().from(job).where(eq(job.id, id));
  if (!row) return c.json({ error: "Job not found" }, 404);

  const [[summary], applications, events, statements, ratings] = await Promise.all([
    withMilestones([row]),
    db.select().from(application).where(eq(application.jobId, id)).orderBy(asc(application.createdAt)),
    db.select().from(activity).where(eq(activity.jobId, id)).orderBy(desc(activity.id)).limit(200),
    evidenceFor(id),
    ratingsWhere(eq(rating.jobId, id)),
  ]);
  return c.json<JobDetail>({
    ...summary!,
    feeBps: row.feeBps,
    reviewPeriod: row.reviewPeriod,
    accepted: row.accepted,
    closed: row.closed,
    completed: row.completed,
    txHash: row.txHash,
    applications: applications.map((a) => ({
      applicant: getAddress(a.applicant),
      message: a.message,
      createdAt: a.createdAt.toString(),
    })),
    activity: events.map((e) => ({
      id: e.id,
      type: e.type,
      actor: checksum(e.actor),
      position: e.position,
      detail: e.detail,
      timestamp: e.timestamp.toString(),
      txHash: e.txHash,
    })),
    evidence: statements,
    ratings,
  });
});

/** Jobs an account applied to, whether or not it was hired. */
app.get("/api/accounts/:address/applications", async (c) => {
  const address = parseAddress(c.req.param("address"));
  if (!address) return c.json({ error: "Invalid address" }, 400);
  const rows = await db
    .select({ job })
    .from(application)
    .innerJoin(job, eq(job.id, application.jobId))
    .where(eq(application.applicant, address))
    .orderBy(desc(application.createdAt))
    .limit(100);
  return c.json<JobListResponse>({
    items: await withMilestones(rows.map((row) => row.job)),
    total: rows.length,
  });
});

// ------------------------------------------------------------------ disputes

/** Query: juror (address) limits the list to cases that juror was drawn for. */
app.get("/api/disputes", async (c) => {
  const raw = c.req.query("juror");
  let where: SQL | undefined;
  if (raw) {
    const address = parseAddress(raw);
    if (!address) return c.json({ error: "Invalid juror address" }, 400);
    const duties = await db
      .select({ id: juryDuty.disputeId })
      .from(juryDuty)
      .where(eq(juryDuty.juror, address));
    if (duties.length === 0) return c.json<DisputeListResponse>({ items: [] });
    where = inArray(
      dispute.id,
      duties.map((duty) => duty.id),
    );
  }
  const rows = await db.select().from(dispute).where(where).orderBy(desc(dispute.id)).limit(100);
  return c.json<DisputeListResponse>({ items: await disputeDtos(rows) });
});

app.get("/api/disputes/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1)
    return c.json({ error: "Invalid dispute id" }, 400);
  const [row] = await db.select().from(dispute).where(eq(dispute.id, id));
  if (!row) return c.json({ error: "Dispute not found" }, 404);

  const [[summary], [parent], [item], statements] = await Promise.all([
    disputeDtos([row]),
    db.select().from(job).where(eq(job.id, row.jobId)),
    db
      .select()
      .from(milestone)
      .where(and(eq(milestone.jobId, row.jobId), eq(milestone.position, row.position))),
    evidenceFor(row.jobId, row.position),
  ]);
  return c.json<DisputeDetail>({
    ...summary!,
    jobDescription: parent!.description,
    workLink: item!.workLink,
    contentHash: item!.contentHash,
    evidence: statements,
  });
});

// ------------------------------------------------------------------ profiles

app.get("/api/profiles/:address", async (c) => {
  const address = parseAddress(c.req.param("address"));
  if (!address) return c.json({ error: "Invalid address" }, 400);
  const [[row], [stake], ratings, jobs] = await Promise.all([
    db.select().from(profile).where(eq(profile.id, address)),
    db.select().from(juror).where(eq(juror.id, address)),
    ratingsWhere(eq(rating.ratee, address)),
    db
      .select()
      .from(job)
      .where(and(or(eq(job.client, address), eq(job.freelancer, address)), statusFilter.completed))
      .orderBy(desc(job.createdAt))
      .limit(50),
  ]);
  return c.json<ProfileResponse>({
    address: getAddress(address),
    jobsAsClient: row?.jobsAsClient ?? 0,
    jobsAsFreelancer: row?.jobsAsFreelancer ?? 0,
    ratingCount: row?.ratingCount ?? 0,
    ratingSum: row?.ratingSum ?? 0,
    staked: (stake?.staked ?? 0n).toString(),
    ratings,
    jobs: await withMilestones(jobs),
  });
});

/** Sums are cast to text, because a JavaScript number cannot hold a wei amount. */
const sumOf = (value: SQL) => sql<string>`coalesce(sum(${value}), 0)::text`;

app.get("/api/stats", async (c) => {
  const total = async (table: typeof job | typeof milestone | typeof juror, where?: SQL) =>
    (await db.select({ value: count() }).from(table).where(where))[0]?.value ?? 0;
  const [jobs, openJobs, milestonesPaid, jurors, sums, decided] = await Promise.all([
    total(job),
    total(job, statusFilter.open),
    total(milestone, inArray(milestone.state, ["Approved", "Resolved"])),
    total(juror, gte(juror.staked, 1n)),
    db
      .select({
        token: job.token,
        jobs: sql<number>`count(distinct ${job.id})::int`,
        total: sumOf(sql`${milestone.amount}`),
        locked: sumOf(sql`case when ${milestone.settledAt} is null then ${milestone.amount} else 0 end`),
        toFreelancers: sumOf(sql`${milestone.toFreelancer}`),
        toClients: sumOf(sql`${milestone.toClient}`),
      })
      .from(milestone)
      .innerJoin(job, eq(job.id, milestone.jobId))
      .groupBy(job.token),
    db
      .select({ ruling: dispute.ruling, value: count() })
      .from(dispute)
      .where(eq(dispute.phase, "Resolved"))
      .groupBy(dispute.ruling),
  ]);
  const decisions = (name: RulingName) => decided.find((row) => row.ruling === name)?.value ?? 0;
  return c.json<StatsResponse>({
    jobs,
    openJobs,
    milestonesPaid,
    jurors,
    volumes: sums
      .map(({ token, ...sum }) => ({
        token: checksum(token),
        ...sum,
        fees: (
          BigInt(sum.total) -
          BigInt(sum.locked) -
          BigInt(sum.toFreelancers) -
          BigInt(sum.toClients)
        ).toString(),
      }))
      // ETH first, then a fixed order for the tokens.
      .sort((a, b) => (a.token ?? "").localeCompare(b.token ?? "")),
    rulings: {
      clientWins: decisions("ClientWins"),
      freelancerWins: decisions("FreelancerWins"),
      split: decisions("Split"),
    },
  });
});

export default app;
