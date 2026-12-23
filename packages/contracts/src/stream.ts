import { z } from "zod";
import { AudienceSchema } from "./conversations.ts";

/** Messages pushed to the browser over /api/v1/stream. They say *what changed*, never the data itself. */
export const StreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello") }),
  z.object({
    type: z.literal("entity.updated"),
    repoId: z.string(),
    divisionIds: z.array(z.string()),
    pulls: z.number().int(),
    issues: z.number().int(),
  }),
  z.object({ type: z.literal("config.changed"), scope: z.string() }),
  z.object({ type: z.literal("sync.health"), connectionId: z.string() }),
  z.object({
    type: z.literal("message.created"),
    threadId: z.string().nullable(),
    channelId: z.string().nullable(),
    audience: AudienceSchema,
  }),
]);
export type StreamEvent = z.infer<typeof StreamEventSchema>;

/** What a webhook setup needs, shown once when the secret is created. */
export const WebhookSetupSchema = z.object({
  url: z.string(),
  secret: z.string(),
  events: z.array(z.string()),
});
export type WebhookSetup = z.infer<typeof WebhookSetupSchema>;
