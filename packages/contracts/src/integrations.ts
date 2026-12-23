import { z } from "zod";
import { CapabilityFlagsSchema } from "./capabilities.ts";
import { IssueSchema, PullRequestSchema } from "./entities.ts";
import { ProviderKindSchema } from "./ids.ts";

export const ConnectionStatusSchema = z.enum([
  "ok",
  "probing",
  "auth_failed",
  "rate_limited",
  "error",
  "disabled",
]);
export type ConnectionStatus = z.infer<typeof ConnectionStatusSchema>;

/** Admin view of a provider connection. Tokens never leave the server. */
export const ConnectionSchema = z.object({
  id: z.uuid(),
  kind: ProviderKindSchema,
  name: z.string(),
  baseUrl: z.url(),
  orgs: z.array(z.string()),
  enabled: z.boolean(),
  hasToken: z.boolean(),
  hasWriteToken: z.boolean(),
  tokenIdentity: z.string().nullable(),
  serverVersion: z.string().nullable(),
  capabilities: CapabilityFlagsSchema.nullable(),
  probeNotes: z.array(z.string()),
  status: ConnectionStatusSchema,
  lastError: z.string().nullable(),
  lastSuccessAt: z.iso.datetime({ offset: true }).nullable(),
  pausedUntil: z.iso.datetime({ offset: true }).nullable(),
  rateLimitRemaining: z.number().int().nullable(),
  repoCount: z.number().int(),
  syncingRepoCount: z.number().int(),
  webhookConfigured: z.boolean(),
  lastWebhookAt: z.iso.datetime({ offset: true }).nullable(),
  /** The oldest successful sync among synced repositories, so staleness is visible. */
  oldestSyncAt: z.iso.datetime({ offset: true }).nullable(),
});
export type Connection = z.infer<typeof ConnectionSchema>;

export const ConnectionInputSchema = z.object({
  kind: ProviderKindSchema,
  name: z.string().trim().min(1).max(60),
  /** GitHub.com: https://github.com. GitHub Enterprise Server or Gitea: the server's address. */
  baseUrl: z.url(),
  token: z.string().trim().min(1),
  writeToken: z.string().trim().min(1).optional(),
  orgs: z.array(z.string().trim().min(1)).default([]),
});
export type ConnectionInput = z.infer<typeof ConnectionInputSchema>;

export const ConnectionPatchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  orgs: z.array(z.string().trim().min(1)).optional(),
  enabled: z.boolean().optional(),
  /** Replace the stored token. Omit to keep it. */
  token: z.string().trim().min(1).optional(),
  writeToken: z.string().trim().min(1).nullable().optional(),
});

export const AdminRepositorySchema = z.object({
  id: z.string(),
  connectionId: z.uuid(),
  provider: ProviderKindSchema,
  fullName: z.string(),
  visibility: z.enum(["public", "internal", "private"]),
  archived: z.boolean(),
  url: z.url(),
  primaryDivisionId: z.uuid().nullable(),
  watcherDivisionIds: z.array(z.uuid()),
  syncEnabled: z.boolean(),
  lastSyncedAt: z.iso.datetime({ offset: true }).nullable(),
  lastError: z.string().nullable(),
  openPullRequests: z.number().int(),
  openIssues: z.number().int(),
});
export type AdminRepository = z.infer<typeof AdminRepositorySchema>;

export const RepositoryPatchSchema = z.object({
  primaryDivisionId: z.uuid().nullable().optional(),
  watcherDivisionIds: z.array(z.uuid()).optional(),
  syncEnabled: z.boolean().optional(),
});

const RepositoryRefSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  provider: ProviderKindSchema,
});
const ThreadRefSchema = z
  .object({ id: z.uuid(), messageCount: z.number().int() })
  .nullable();
export const PullRequestListItemSchema = PullRequestSchema.extend({
  repository: RepositoryRefSchema,
  thread: ThreadRefSchema,
});
export const IssueListItemSchema = IssueSchema.extend({
  repository: RepositoryRefSchema,
  thread: ThreadRefSchema,
});
export type PullRequestListItem = z.infer<typeof PullRequestListItemSchema>;
export type IssueListItem = z.infer<typeof IssueListItemSchema>;

const ListMeta = {
  nextCursor: z.string().nullable(),
  /** What each provider in the result can and cannot supply, so the UI can say so honestly. */
  providers: z.array(
    z.object({
      provider: ProviderKindSchema,
      capabilities: CapabilityFlagsSchema.nullable(),
    }),
  ),
  lastSyncedAt: z.iso.datetime({ offset: true }).nullable(),
  counts: z.object({ open: z.number().int(), total: z.number().int() }),
};
export const PullRequestListSchema = z.object({
  items: z.array(PullRequestListItemSchema),
  ...ListMeta,
});
export const IssueListSchema = z.object({
  items: z.array(IssueListItemSchema),
  ...ListMeta,
});
export type PullRequestList = z.infer<typeof PullRequestListSchema>;
export type IssueList = z.infer<typeof IssueListSchema>;

export const ListQuerySchema = z.object({
  division: z.uuid().optional(),
  provider: z.enum(["github", "gitea"]).optional(),
  state: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  label: z.string().trim().max(100).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListQuery = z.infer<typeof ListQuerySchema>;
