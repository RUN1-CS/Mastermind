import { z } from "zod";
import { PermissionSchema } from "./access.ts";
import {
  IssueListItemSchema,
  PullRequestListItemSchema,
} from "./integrations.ts";

const Timestamp = z.iso.datetime({ offset: true });

export const MarkSchema = z.enum(["resolution", "decision"]);
export type Mark = z.infer<typeof MarkSchema>;

export const MessageSchema = z.object({
  id: z.uuid(),
  threadId: z.uuid().nullable(),
  channelId: z.uuid().nullable(),
  /** Null for system messages and for people who have since been removed. */
  author: z
    .object({ id: z.uuid().nullable(), displayName: z.string() })
    .nullable(),
  kind: z.enum(["user", "system"]),
  body: z.string(),
  /** System messages carry a code and parameters, and are worded in the reader's language. */
  system: z
    .object({ event: z.string(), params: z.record(z.string(), z.string()) })
    .nullable(),
  mark: MarkSchema.nullable(),
  markedBy: z.string().nullable(),
  createdAt: Timestamp,
  deleted: z.boolean(),
});
export type Message = z.infer<typeof MessageSchema>;

export const ThreadSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["entity", "topic"]),
  title: z.string(),
  entityId: z.string().nullable(),
  entityKind: z.enum(["pull_request", "issue"]).nullable(),
  channelIds: z.array(z.uuid()),
  messageCount: z.number().int(),
  decisionCount: z.number().int(),
  resolved: z.boolean(),
  lastActivityAt: Timestamp,
  createdAt: Timestamp,
});
export type Thread = z.infer<typeof ThreadSchema>;

/** Why an action is or is not available, so the card can explain a disabled button. */
export const ActionStateSchema = z.enum([
  "ok",
  "no_write_token",
  "unsupported",
  "no_permission",
  "not_applicable",
]);
export type ActionState = z.infer<typeof ActionStateSchema>;

export const EntitySummarySchema = z.union([
  PullRequestListItemSchema.extend({ entityKind: z.literal("pull_request") }),
  IssueListItemSchema.extend({ entityKind: z.literal("issue") }),
]);

export const ThreadDetailSchema = z.object({
  thread: ThreadSchema,
  entity: EntitySummarySchema.nullable(),
  messages: z.array(MessageSchema),
  canPost: z.boolean(),
  actions: z.object({
    requestReview: ActionStateSchema,
    assign: ActionStateSchema,
    escalate: ActionStateSchema,
  }),
});
export type ThreadDetail = z.infer<typeof ThreadDetailSchema>;

export const FeedItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message"),
    at: Timestamp,
    message: MessageSchema,
  }),
  z.object({
    type: z.literal("thread"),
    at: Timestamp,
    thread: ThreadSchema,
    entity: EntitySummarySchema.nullable(),
  }),
]);
export type FeedItem = z.infer<typeof FeedItemSchema>;
export const FeedSchema = z.object({
  items: z.array(FeedItemSchema),
  nextBefore: Timestamp.nullable(),
  canPost: z.boolean(),
});
export type Feed = z.infer<typeof FeedSchema>;

const Body = z.string().trim().min(1).max(20000);
export const PostMessageSchema = z.object({ body: Body });
export const CreateThreadSchema = z.union([
  z.object({ entityId: z.string().min(1) }),
  z.object({
    title: z.string().trim().min(1).max(200),
    channelId: z.uuid(),
    body: Body,
  }),
]);
export const MarkMessageSchema = z.object({ mark: MarkSchema });
export const ShareThreadSchema = z.object({ channelId: z.uuid() });
export const EscalateSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
  ownerUserId: z.uuid(),
  nextAction: z.string().trim().min(1).max(1000),
});
export const ActionBodySchema = z.object({
  login: z.string().trim().min(1).max(100),
});

/** Who may hear about a new message: any of these audiences. A null permission means every signed-in person. */
export const AudienceSchema = z.array(
  z.object({
    divisionId: z.string().nullable(),
    permission: PermissionSchema.nullable(),
  }),
);
export type Audience = z.infer<typeof AudienceSchema>;
