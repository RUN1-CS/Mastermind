import { Hono } from "hono";
import { z } from "zod";
import {
  AssignmentInputSchema,
  OidcProviderInputSchema,
  type AccessOverview,
  type OidcProvider,
} from "@mastermind/contracts";
import { encryptSecret } from "../../crypto.ts";
import {
  addAssignment,
  countDirectOrgAdmins,
  getAssignment,
  listAssignments,
  listRoles,
  removeAssignment,
} from "../../db/access.ts";
import { listAudit } from "../../db/audit.ts";
import {
  deleteProvider,
  getProvider,
  listProviders,
  upsertProvider,
  type ProviderRow,
} from "../../db/oidc.ts";
import { deleteUserSessions } from "../../db/sessions.ts";
import { getUser, listUsers, setDisabled } from "../../db/users.ts";
import { AppError } from "../../errors.ts";
import type { AppEnv, Services } from "../../services.ts";
import { requirePermission } from "../auth/guards.ts";
import { discover, explainDiscoveryError } from "../auth/oidc.ts";
import { conflictOnDuplicate, readJson } from "../organization/routes.ts";

const toProvider = (row: ProviderRow): OidcProvider => ({
  id: row.id,
  name: row.name,
  issuer: row.issuer,
  clientId: row.client_id,
  hasSecret: row.client_secret_enc !== "",
  scopes: row.scopes,
  claimMap: row.claim_map,
  allowedDomains: row.allowed_domains,
  linkByEmail: row.link_by_email,
  enabled: row.enabled,
});

export function adminRoutes(services: Services) {
  const app = new Hono<AppEnv>();
  const pool = services.pool;

  // ---- access: users, roles, assignments ----
  app.get("/admin/access", async (c) => {
    requirePermission(c, "access.manage");
    const [users, roles, assignments] = await Promise.all([
      listUsers(pool),
      listRoles(pool),
      listAssignments(pool),
    ]);
    const body: AccessOverview = {
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.display_name,
        disabled: u.disabled,
        lastLoginAt: u.last_login_at?.toISOString() ?? null,
      })),
      roles,
      assignments,
    };
    return c.json(body);
  });

  app.post("/admin/assignments", async (c) => {
    requirePermission(c, "access.manage");
    const input = await readJson(c, AssignmentInputSchema);
    if (input.subjectType === "user" && !(await getUser(pool, input.subjectId)))
      throw new AppError("not_found", "User not found");
    const created = await addAssignment(pool, input, c.get("auth")!.user.id);
    if (!created)
      throw new AppError("conflict", "That assignment already exists");
    await services.audit(c, {
      action: "access.assign",
      targetType: "assignment",
      targetId: created.id,
      after: created,
    });
    return c.json(created, 201);
  });

  app.delete("/admin/assignments/:id", async (c) => {
    requirePermission(c, "access.manage");
    const assignment = await getAssignment(pool, c.req.param("id"));
    if (!assignment) throw new AppError("not_found", "Assignment not found");
    const roles = await listRoles(pool);
    const isAdminGrant =
      roles.find((r) => r.id === assignment.roleId)?.key === "org_admin" &&
      assignment.scope.type === "org" &&
      assignment.subjectType === "user";
    if (
      isAdminGrant &&
      (await countDirectOrgAdmins(pool, assignment.id)) === 0
    ) {
      throw new AppError(
        "conflict",
        "This is the last Org Admin. Make someone else an Org Admin first.",
      );
    }
    await removeAssignment(pool, assignment.id);
    await services.audit(c, {
      action: "access.unassign",
      targetType: "assignment",
      targetId: assignment.id,
      before: assignment,
    });
    return c.json({ ok: true });
  });

  app.patch("/admin/users/:id", async (c) => {
    const auth = requirePermission(c, "access.manage");
    const { disabled } = await readJson(c, z.object({ disabled: z.boolean() }));
    const user = await getUser(pool, c.req.param("id"));
    if (!user) throw new AppError("not_found", "User not found");
    if (disabled && user.id === auth.user.id)
      throw new AppError("conflict", "You cannot disable your own account");
    if (disabled && (await countDirectOrgAdmins(pool)) === 1) {
      const { rows } = await pool.query(
        `select 1 from role_assignments a join roles r on r.id = a.role_id and r.key = 'org_admin'
          where a.subject_type = 'user' and a.subject_id = $1 and a.scope_type = 'org'`,
        [user.id],
      );
      if (rows.length > 0)
        throw new AppError(
          "conflict",
          "This is the last Org Admin. Make someone else an Org Admin first.",
        );
    }
    await setDisabled(pool, user.id, disabled);
    if (disabled) await deleteUserSessions(pool, user.id);
    await services.audit(c, {
      action: disabled ? "access.user.disable" : "access.user.enable",
      targetType: "user",
      targetId: user.id,
    });
    return c.json({ ok: true });
  });

  // ---- identity providers ----
  app.get("/admin/oidc-providers", async (c) => {
    requirePermission(c, "access.manage");
    return c.json({ providers: (await listProviders(pool)).map(toProvider) });
  });

  app.put("/admin/oidc-providers/:id", async (c) => {
    requirePermission(c, "access.manage");
    const input = await readJson(c, OidcProviderInputSchema);
    if (input.id !== c.req.param("id"))
      throw new AppError(
        "validation_failed",
        "The id in the body must match the URL",
      );
    const existing = await getProvider(pool, input.id);
    if (!existing && !input.clientSecret)
      throw new AppError(
        "validation_failed",
        "A client secret is required for a new provider",
      );
    const { MASTER_KEY } = services.config;
    await upsertProvider(pool, {
      id: input.id,
      name: input.name,
      issuer: input.issuer,
      client_id: input.clientId,
      client_secret_enc: input.clientSecret
        ? encryptSecret(input.clientSecret, MASTER_KEY)
        : null,
      scopes: input.scopes,
      claim_map: input.claimMap,
      allowed_domains: input.allowedDomains,
      link_by_email: input.linkByEmail,
      enabled: input.enabled,
    });
    // Never write the secret itself to the audit log.
    const { clientSecret: _omit, ...safe } = input;
    await services.audit(c, {
      action: existing
        ? "identity.provider.update"
        : "identity.provider.create",
      targetType: "oidc_provider",
      targetId: input.id,
      after: safe,
    });
    return c.json(toProvider((await getProvider(pool, input.id))!));
  });

  app.delete("/admin/oidc-providers/:id", async (c) => {
    requirePermission(c, "access.manage");
    const provider = await getProvider(pool, c.req.param("id"));
    if (!provider) throw new AppError("not_found", "Provider not found");
    const others = (await listProviders(pool, true)).filter(
      (p) => p.id !== provider.id,
    );
    if (provider.enabled && others.length === 0)
      throw new AppError(
        "conflict",
        "This is the only enabled provider; deleting it would lock everyone out",
      );
    await deleteProvider(pool, provider.id);
    await services.audit(c, {
      action: "identity.provider.delete",
      targetType: "oidc_provider",
      targetId: provider.id,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/oidc-providers/:id/test", async (c) => {
    requirePermission(c, "access.manage");
    const provider = await getProvider(pool, c.req.param("id"));
    if (!provider) throw new AppError("not_found", "Provider not found");
    try {
      const config = await discover(services, provider, true);
      return c.json({ ok: true, issuer: config.serverMetadata().issuer });
    } catch (error) {
      return c.json({ ok: false, message: explainDiscoveryError(error) });
    }
  });

  // ---- audit ----
  app.get("/admin/audit", async (c) => {
    requirePermission(c, "audit.view");
    const limit = Math.min(Number(c.req.query("limit") ?? 100) || 100, 500);
    return c.json({ entries: await listAudit(pool, limit) });
  });

  return app;
}

export { conflictOnDuplicate };
