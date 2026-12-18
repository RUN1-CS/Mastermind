import { z } from "zod";

/** Git providers with an adapter. Add new kinds here when an adapter exists. */
export const PROVIDER_KINDS = ["github", "gitea"] as const;
export const ProviderKindSchema = z.enum(PROVIDER_KINDS);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

/** Provider filter used in the UI and URLs. */
export const ProviderFilterSchema = z.enum(["all", ...PROVIDER_KINDS]);
export type ProviderFilter = z.infer<typeof ProviderFilterSchema>;

const SEGMENT = /^[A-Za-z0-9_.-]+$/;

export interface EntityIdParts {
  provider: ProviderKind;
  /** The provider's immutable repository ID (not its name). */
  repoId: string;
  /** Pull request or issue number; alerts and checks use the provider's own identifier. */
  number: string;
}

/** Namespaced entity ID: `${provider}:${repoId}:${number}`. */
export const EntityIdSchema = z
  .string()
  .refine((value) => parseEntityId(value) !== null, {
    message: "Invalid entity ID",
  });
export type EntityId = string;

export function makeEntityId(parts: {
  provider: ProviderKind;
  repoId: string | number;
  number: string | number;
}): EntityId {
  const repoId = String(parts.repoId);
  const number = String(parts.number);
  if (!SEGMENT.test(repoId) || !SEGMENT.test(number)) {
    throw new Error(`Invalid entity ID segment: ${repoId}:${number}`);
  }
  return `${parts.provider}:${repoId}:${number}`;
}

export function parseEntityId(id: string): EntityIdParts | null {
  const segments = id.split(":");
  if (segments.length !== 3) return null;
  const [provider, repoId, number] = segments as [string, string, string];
  const kind = ProviderKindSchema.safeParse(provider);
  if (!kind.success) return null;
  if (!SEGMENT.test(repoId) || !SEGMENT.test(number)) return null;
  return { provider: kind.data, repoId, number };
}
