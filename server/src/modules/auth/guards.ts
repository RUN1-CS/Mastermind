import { can, type AccessTarget, type Permission } from "@mastermind/contracts";
import { AppError } from "../../errors.ts";
import type { AppContext, AuthContext } from "../../services.ts";

export function requireAuth(c: AppContext): AuthContext {
  const auth = c.get("auth");
  if (!auth) throw new AppError("unauthenticated", "Sign in required");
  return auth;
}

/** The one place permissions are enforced for the API. Every protected route goes through here. */
export function requirePermission(
  c: AppContext,
  permission: Permission,
  target: AccessTarget = {},
): AuthContext {
  const auth = requireAuth(c);
  if (!can(auth.grants, permission, target))
    throw new AppError("forbidden", "You do not have permission to do this", {
      permission,
    });
  return auth;
}
