import { z } from "zod";
import { EntityIdSchema, ProviderKindSchema } from "./ids.ts";
import { SignalsSchema } from "./signals.ts";

const Timestamp = z.iso.datetime({ offset: true });

export const SeveritySchema = z.enum(["critical", "high", "medium", "low"]);
export type Severity = z.infer<typeof SeveritySchema>;

export const RepositorySchema = z.object({
  id: EntityIdSchema,
  provider: ProviderKindSchema,
  connectionId: z.string(),
  externalId: z.string(),
  owner: z.string(),
  name: z.string(),
  defaultBranch: z.string(),
  visibility: z.enum(["public", "internal", "private"]),
  archived: z.boolean(),
  url: z.url(),
  primaryDivisionId: z.string().nullable(),
  watcherDivisionIds: z.array(z.string()).default([]),
});
export type Repository = z.infer<typeof RepositorySchema>;

export const ReviewStateSchema = z.enum([
  "pending",
  "approved",
  "changes_requested",
  "commented",
  "dismissed",
]);
export type ReviewState = z.infer<typeof ReviewStateSchema>;

export const PersonRefSchema = z.object({
  login: z.string(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
});
export type PersonRef = z.infer<typeof PersonRefSchema>;

export const CheckConclusionSchema = z.enum([
  "success",
  "failure",
  "neutral",
  "cancelled",
  "timed_out",
  "skipped",
  "pending",
]);
export type CheckConclusion = z.infer<typeof CheckConclusionSchema>;

export const CheckResultSchema = z.object({
  id: EntityIdSchema,
  repoId: EntityIdSchema.optional(),
  headSha: z.string(),
  name: z.string(),
  status: z.enum(["queued", "in_progress", "completed"]),
  conclusion: CheckConclusionSchema.nullable(),
  /** Check runs where the provider has them, commit statuses otherwise. */
  source: z.enum(["check_run", "commit_status"]),
  url: z.url().nullable(),
  startedAt: Timestamp.nullable(),
  completedAt: Timestamp.nullable(),
});
export type CheckResult = z.infer<typeof CheckResultSchema>;

export const PullRequestSchema = z.object({
  id: EntityIdSchema,
  repoId: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  author: PersonRefSchema,
  state: z.enum(["draft", "open", "merged", "closed"]),
  reviewers: z
    .array(z.object({ person: PersonRefSchema, state: ReviewStateSchema }))
    .default([]),
  checksSummary: z.object({
    total: z.number().int().nonnegative(),
    passing: z.number().int().nonnegative(),
    failing: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
  }),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  changedFiles: z.number().int().nonnegative(),
  labels: z.array(z.string()).default([]),
  milestone: z.string().nullable(),
  linkedIssueIds: z.array(EntityIdSchema).default([]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  mergedAt: Timestamp.nullable(),
  signals: SignalsSchema,
  url: z.url(),
});
export type PullRequest = z.infer<typeof PullRequestSchema>;

export const IssueSchema = z.object({
  id: EntityIdSchema,
  repoId: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  author: PersonRefSchema,
  assignees: z.array(PersonRefSchema).default([]),
  state: z.enum(["open", "closed"]),
  labels: z.array(z.string()).default([]),
  milestone: z.string().nullable(),
  kind: z.enum([
    "bug",
    "feature",
    "rfc",
    "adr",
    "vulnerability",
    "incident",
    "task",
    "other",
  ]),
  severity: SeveritySchema.nullable(),
  linkedPullRequestIds: z.array(EntityIdSchema).default([]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  closedAt: Timestamp.nullable(),
  signals: SignalsSchema,
  url: z.url(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const SecurityAlertSchema = z.object({
  id: EntityIdSchema,
  repoId: z.string(),
  /** Native alerts come from the provider; external ones come from scanners or label conventions. */
  source: z.enum(["native", "external_scanner", "label_convention"]),
  scanner: z.string().nullable(),
  severity: SeveritySchema,
  state: z.enum(["open", "fixed", "dismissed"]),
  title: z.string(),
  firstSeenAt: Timestamp,
  fixedAt: Timestamp.nullable(),
  slaDueAt: Timestamp.nullable(),
  linkedFixPullRequestId: EntityIdSchema.nullable(),
  url: z.url().nullable(),
});
export type SecurityAlert = z.infer<typeof SecurityAlertSchema>;

export const MetricSampleSchema = z.object({
  metric: z.string(),
  scope: z.string(),
  bucketStart: Timestamp,
  bucket: z.enum(["day", "week"]),
  value: z.number(),
  sampleCount: z.number().int().nonnegative(),
  /** False when the data reaches back before the backfill window. */
  complete: z.boolean(),
});
export type MetricSample = z.infer<typeof MetricSampleSchema>;
