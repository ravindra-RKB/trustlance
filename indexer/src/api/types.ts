/**
 * Response types of the HTTP API. The web app imports these types directly, so a change here that breaks a
 * page fails the type check. Amounts and timestamps are decimal strings because JSON has no bigint.
 */
type Hex = `0x${string}`;

export type MilestoneState = "Funded" | "Submitted" | "Approved" | "Disputed" | "Resolved" | "Refunded";
export type DisputePhase = "Drawing" | "Voting" | "Resolved";
export type RulingName = "None" | "ClientWins" | "FreelancerWins" | "Split";
export type JobStatus = "open" | "invited" | "active" | "disputed" | "completed" | "cancelled";

export const JOB_STATUSES: readonly JobStatus[] = [
  "open",
  "invited",
  "active",
  "disputed",
  "completed",
  "cancelled",
];
export const JOB_CATEGORIES = ["Design", "Development", "Writing", "Marketing", "Video", "Other"] as const;

export type MilestoneDto = {
  position: number;
  title: string;
  amount: string;
  deadline: string;
  state: MilestoneState;
  workLink: string | null;
  contentHash: Hex | null;
  submittedAt: string | null;
  reviewEndsAt: string | null;
  disputeId: number | null;
  /** Final split, set when the milestone ends. The rest of the amount is the platform fee. */
  toClient: string | null;
  toFreelancer: string | null;
  settledAt: string | null;
  settledTx: Hex | null;
};

export type JobSummary = {
  id: Hex;
  jobNumber: number;
  client: Hex;
  freelancer: Hex | null;
  token: Hex | null;
  total: string;
  status: JobStatus;
  title: string;
  description: string;
  category: string;
  skills: string[];
  demo: boolean;
  applicantCount: number;
  createdAt: string;
  milestones: MilestoneDto[];
};

export type JobListResponse = { items: JobSummary[]; total: number };

/** Everything that can appear in the history of a job. */
export type ActivityType =
  | "JobCreated"
  | "Applied"
  | "FreelancerInvited"
  | "InvitationWithdrawn"
  | "JobAccepted"
  | "JobCancelled"
  | "JobCompleted"
  | "WorkSubmitted"
  | "MilestoneApproved"
  | "MilestoneClaimed"
  | "MilestoneRefunded"
  | "DeadlineExtended"
  | "DisputeOpened"
  | "EvidenceSubmitted"
  | "JurorsDrawn"
  | "ResolvedByCourt"
  | "ResolvedByAgreement"
  | "SettlementProposed"
  | "SettlementAccepted"
  | "Withdrawn"
  | "Rated";

export type ActivityDto = {
  id: string;
  type: ActivityType;
  actor: Hex | null;
  position: number | null;
  detail: string | null;
  timestamp: string;
  txHash: Hex;
};

export type ApplicationDto = { applicant: Hex; message: string; createdAt: string };
export type EvidenceDto = { id: string; position: number; party: Hex; text: string; timestamp: string };
export type RatingDto = {
  jobId: Hex;
  jobTitle: string;
  rater: Hex;
  ratee: Hex;
  stars: number;
  comment: string;
  timestamp: string;
};

export type JobDetail = JobSummary & {
  feeBps: number;
  reviewPeriod: number;
  accepted: boolean;
  closed: boolean;
  completed: boolean;
  txHash: Hex;
  applications: ApplicationDto[];
  activity: ActivityDto[];
  evidence: EvidenceDto[];
  ratings: RatingDto[];
};

export type JurorVoteDto = {
  juror: Hex;
  committed: boolean;
  vote: string | null;
  slashed: string;
  ethReward: string;
  stakeReward: string;
};

export type DisputeSummary = {
  id: number;
  jobId: Hex;
  jobTitle: string;
  demo: boolean;
  position: number;
  milestoneTitle: string;
  amount: string;
  token: Hex | null;
  client: Hex;
  freelancer: Hex;
  phase: DisputePhase;
  ruling: RulingName;
  reason: string;
  requestId: string | null;
  createdAt: string;
  commitEndsAt: string | null;
  revealEndsAt: string | null;
  votesClient: number;
  votesFreelancer: number;
  jurors: JurorVoteDto[];
};

export type DisputeDetail = DisputeSummary & {
  jobDescription: string;
  workLink: string | null;
  contentHash: Hex | null;
  evidence: EvidenceDto[];
};

export type DisputeListResponse = { items: DisputeSummary[] };

export type ProfileResponse = {
  address: Hex;
  jobsAsClient: number;
  jobsAsFreelancer: number;
  ratingCount: number;
  ratingSum: number;
  staked: string;
  ratings: RatingDto[];
  jobs: JobSummary[];
};

/** All jobs in one currency, added up. `locked + toFreelancers + toClients + fees` is always `total`. */
export type VolumeDto = {
  token: Hex | null;
  jobs: number;
  total: string;
  locked: string;
  toFreelancers: string;
  toClients: string;
  fees: string;
};

export type StatsResponse = {
  jobs: number;
  openJobs: number;
  milestonesPaid: number;
  jurors: number;
  volumes: VolumeDto[];
  rulings: { clientWins: number; freelancerWins: number; split: number };
};
