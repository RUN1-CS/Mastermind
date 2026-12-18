import { z } from "zod";

export const HealthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  time: z.iso.datetime(),
});
export type Health = z.infer<typeof HealthSchema>;

export const ReadinessSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.object({
    database: z.boolean(),
    migrations: z.boolean(),
  }),
});
export type Readiness = z.infer<typeof ReadinessSchema>;
