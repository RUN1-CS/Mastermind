import { z } from "zod";

/** Probed per connection, never assumed per provider. */
export const CapabilityFlagsSchema = z.object({
  supportsNativeSecurityAlerts: z.boolean(),
  supportsWorkflowCheckRuns: z.boolean(),
  supportsGraphqlSearch: z.boolean(),
  supportsReviewRequestsApi: z.boolean(),
});
export type CapabilityFlags = z.infer<typeof CapabilityFlagsSchema>;
export type CapabilityKey = keyof CapabilityFlags;

export const CAPABILITY_KEYS = Object.keys(
  CapabilityFlagsSchema.shape,
) as CapabilityKey[];

/** Everything off: the safe assumption until a connection has been probed. */
export const NO_CAPABILITIES: CapabilityFlags = {
  supportsNativeSecurityAlerts: false,
  supportsWorkflowCheckRuns: false,
  supportsGraphqlSearch: false,
  supportsReviewRequestsApi: false,
};

/** Returns the capabilities a feature needs that the connection lacks. */
export function missingCapabilities(
  flags: CapabilityFlags,
  required: readonly CapabilityKey[],
): CapabilityKey[] {
  return required.filter((key) => !flags[key]);
}
