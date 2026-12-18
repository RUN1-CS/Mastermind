import { z } from "zod";

/** Built-in signal keys. Custom divisions may define more. */
export const BUILTIN_SIGNAL_KEYS = [
  "architecture",
  "infra",
  "quality",
] as const;

export const SignalTraceEntrySchema = z.object({
  ruleId: z.string(),
  ruleVersion: z.number().int().nonnegative(),
  signal: z.string(),
  value: z.string().optional(),
  matched: z.string(),
});
export type SignalTraceEntry = z.infer<typeof SignalTraceEntrySchema>;

export const SignalsSchema = z.object({
  tags: z.record(z.string(), z.array(z.string())).default({}),
  flags: z.object({
    touchesSecurityPaths: z.boolean().default(false),
    hasSecurityFlag: z.boolean().default(false),
  }),
  /** True when the changed-file list was capped, so path signals may be incomplete. */
  pathsTruncated: z.boolean().default(false),
  trace: z.array(SignalTraceEntrySchema).default([]),
});
export type Signals = z.infer<typeof SignalsSchema>;

export const EMPTY_SIGNALS: Signals = {
  tags: {},
  flags: { touchesSecurityPaths: false, hasSecurityFlag: false },
  pathsTruncated: false,
  trace: [],
};

/** Names used in the product brief, derived from the generic signal model. */
export function briefSignalView(signals: Signals) {
  return {
    architectureTags: signals.tags["architecture"] ?? [],
    infraTags: signals.tags["infra"] ?? [],
    qualityTags: signals.tags["quality"] ?? [],
    touchesSecurityPaths: signals.flags.touchesSecurityPaths,
    hasSecurityFlag: signals.flags.hasSecurityFlag,
  };
}
