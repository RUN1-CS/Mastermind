import { z } from "zod";

/** Every permission the workspace knows. Roles are named sets of these. */
export const PERMISSIONS = [
  "division.view",
  "channel.post",
  "channel.manage",
  "division.manage",
  "issue.triage",
  "review.request",
  "alert.claim",
  "alert.escalate",
  "rules.manage",
  "sla.manage",
  "integrations.manage",
  "access.manage",
  "audit.view",
  "audit.export",
  "theme.manage",
  "announcement.publish",
] as const;
export const PermissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof PermissionSchema>;

export const SCOPE_TYPES = ["org", "division", "repo", "channel"] as const;
export const ScopeSchema = z
  .object({ type: z.enum(SCOPE_TYPES), id: z.string().min(1).nullable() })
  .refine((scope) => (scope.type === "org") === (scope.id === null), {
    message: "org scope has no id; every other scope needs one",
  });
export type Scope = z.infer<typeof ScopeSchema>;

export const GrantSchema = z.object({
  permission: PermissionSchema,
  scope: ScopeSchema,
});
export type Grant = z.infer<typeof GrantSchema>;

/** What an action touches. A channel action should pass both its channel and its division. */
export interface AccessTarget {
  divisionId?: string | null;
  channelId?: string | null;
  repoId?: string | null;
}

/**
 * Effective permissions are the union of grants; there are no deny rules.
 * Shared by the server (authoritative) and the web app (to hide what would be refused).
 */
export function can(
  grants: readonly Grant[],
  permission: Permission,
  target: AccessTarget = {},
): boolean {
  return grants.some((grant) => {
    if (grant.permission !== permission) return false;
    const { type, id } = grant.scope;
    if (type === "org") return true;
    if (type === "division") return id !== null && id === target.divisionId;
    if (type === "channel") return id !== null && id === target.channelId;
    return id !== null && id === target.repoId;
  });
}

/** True if the permission is held at any scope (used to decide whether to show admin navigation). */
export function canAnywhere(
  grants: readonly Grant[],
  permission: Permission,
): boolean {
  return grants.some((grant) => grant.permission === permission);
}
