import { Hono } from "hono";
import {
  ConnectionInputSchema,
  ConnectionPatchSchema,
  ListQuerySchema,
  RepositoryPatchSchema,
  can,
  type AdminRepository,
  type Connection,
  type WebhookSetup,
} from "@mastermind/contracts";
import { createAdapter } from "../../adapters/index.ts";
import {
  ProviderAuthError,
  RateLimitError,
  TransientError,
} from "../../adapters/http.ts";
import { decryptSecret, encryptSecret, randomToken } from "../../crypto.ts";
import * as db from "../../db/integrations.ts";
import { listDivisions } from "../../db/organization.ts";
import { AppError } from "../../errors.ts";
import type { AppEnv, Services } from "../../services.ts";
import { requireAuth, requirePermission } from "../auth/guards.ts";
import { readJson } from "../organization/routes.ts";
import { discoverRepositories } from "./sync.ts";
import { WEBHOOK_EVENTS } from "./webhook.ts";

const toConnection = (c: db.ConnectionAdminRow): Connection => ({
  id: c.id,
  kind: c.kind,
  name: c.name,
  baseUrl: c.base_url,
  orgs: c.orgs,
  enabled: c.enabled,
  hasToken: c.token_enc !== "",
  hasWriteToken: c.write_token_enc !== null,
  tokenIdentity: c.token_identity,
  serverVersion: c.server_version,
  capabilities: c.capabilities,
  probeNotes: c.probe_notes,
  status: c.enabled ? c.status : "disabled",
  lastError: c.last_error,
  lastSuccessAt: c.last_success_at?.toISOString() ?? null,
  pausedUntil: c.paused_until?.toISOString() ?? null,
  rateLimitRemaining: c.rate_limit_remaining,
  repoCount: c.repo_count,
  syncingRepoCount: c.syncing_repo_count,
  webhookConfigured: c.webhook_secret_enc !== null,
  lastWebhookAt: c.last_webhook_at?.toISOString() ?? null,
  oldestSyncAt: c.oldest_sync_at?.toISOString() ?? null,
});
const toRepo = (r: db.AdminRepoRow): AdminRepository => ({
  id: r.id,
  connectionId: r.connection_id,
  provider: r.kind,
  fullName: `${r.owner}/${r.name}`,
  visibility: r.visibility,
  archived: r.archived,
  url: r.url,
  primaryDivisionId: r.primary_division_id,
  watcherDivisionIds: r.watcher_division_ids,
  syncEnabled: r.sync_enabled,
  lastSyncedAt: r.last_synced_at?.toISOString() ?? null,
  lastError: r.last_error,
  openPullRequests: r.open_prs,
  openIssues: r.open_issues,
});

/** Turns a provider failure while validating a token into a message the admin can act on. */
function probeFailure(error: unknown): AppError {
  if (error instanceof ProviderAuthError)
    return new AppError(
      "validation_failed",
      "The provider rejected this token. Check it and its permissions.",
    );
  if (error instanceof RateLimitError)
    return new AppError(
      "rate_limited",
      "The provider rate limit is exhausted. Try again later.",
    );
  if (error instanceof TransientError)
    return new AppError("validation_failed", error.message);
  return new AppError(
    "validation_failed",
    `Could not validate the connection: ${(error as Error).message}`,
  );
}

export function integrationRoutes(services: Services) {
  const app = new Hono<AppEnv>();
  const pool = services.pool;
  const key = services.config.MASTER_KEY;

  app.get("/admin/connections", async (c) => {
    requirePermission(c, "integrations.manage");
    return c.json({
      connections: (await db.listConnections(pool)).map(toConnection),
    });
  });

  app.post("/admin/connections", async (c) => {
    requirePermission(c, "integrations.manage");
    const input = await readJson(c, ConnectionInputSchema);
    const baseUrl = (
      input.kind === "github" &&
      new URL(input.baseUrl).hostname === "api.github.com"
        ? "https://github.com"
        : input.baseUrl
    ).replace(/\/$/, "");
    if (!/^https?:$/.test(new URL(baseUrl).protocol))
      throw new AppError(
        "validation_failed",
        "The address must start with http:// or https://",
      );
    let probe;
    try {
      probe = await createAdapter(input.kind, {
        baseUrl,
        token: input.token,
      }).probe();
    } catch (error) {
      throw probeFailure(error);
    }
    const row = await db.insertConnection(pool, {
      kind: input.kind,
      name: input.name,
      baseUrl,
      orgs: input.orgs,
      tokenEnc: encryptSecret(input.token, key),
      writeTokenEnc: input.writeToken
        ? encryptSecret(input.writeToken, key)
        : null,
      identity: probe.identity,
      serverVersion: probe.serverVersion,
      capabilities: probe.capabilities,
      notes: probe.notes,
    });
    await services.audit(c, {
      action: "integration.connection.create",
      targetType: "connection",
      targetId: row.id,
      after: {
        kind: row.kind,
        name: row.name,
        baseUrl: row.base_url,
        orgs: row.orgs,
        identity: probe.identity,
      },
    });
    void discoverRepositories(services, row).catch((error) =>
      services.logger.warn({ err: error }, "first repository discovery failed"),
    );
    return c.json(
      toConnection({
        ...row,
        repo_count: 0,
        syncing_repo_count: 0,
        oldest_sync_at: null,
      }),
      201,
    );
  });

  app.patch("/admin/connections/:id", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    const patch = await readJson(c, ConnectionPatchSchema);
    const fields: Record<string, unknown> = {};
    if (patch.name !== undefined) fields["name"] = patch.name;
    if (patch.orgs !== undefined) {
      fields["orgs"] = patch.orgs;
      fields["repos_discovered_at"] = null;
    }
    if (patch.enabled !== undefined) fields["enabled"] = patch.enabled;
    if (patch.token !== undefined) {
      let probe;
      try {
        probe = await createAdapter(conn.kind, {
          baseUrl: conn.base_url,
          token: patch.token,
        }).probe();
      } catch (error) {
        throw probeFailure(error);
      }
      Object.assign(fields, {
        token_enc: encryptSecret(patch.token, key),
        token_identity: probe.identity,
        capabilities: probe.capabilities,
        server_version: probe.serverVersion,
        probe_notes: probe.notes,
        status: "ok",
        last_error: null,
        paused_until: null,
      });
    }
    if (patch.writeToken !== undefined)
      fields["write_token_enc"] =
        patch.writeToken === null ? null : encryptSecret(patch.writeToken, key);
    await db.patchConnection(pool, conn.id, fields);
    // Never log the token values themselves.
    await services.audit(c, {
      action: "integration.connection.update",
      targetType: "connection",
      targetId: conn.id,
      after: {
        ...patch,
        token: patch.token ? "[replaced]" : undefined,
        writeToken: patch.writeToken ? "[replaced]" : patch.writeToken,
      },
    });
    const updated = (await db.listConnections(pool)).find(
      (x) => x.id === conn.id,
    )!;
    return c.json(toConnection(updated));
  });

  app.delete("/admin/connections/:id", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    await db.deleteConnection(pool, conn.id);
    await services.audit(c, {
      action: "integration.connection.delete",
      targetType: "connection",
      targetId: conn.id,
      before: { name: conn.name, kind: conn.kind },
    });
    return c.json({ ok: true });
  });

  app.post("/admin/connections/:id/probe", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    try {
      const probe = await createAdapter(conn.kind, {
        baseUrl: conn.base_url,
        token: decryptSecret(conn.token_enc, key),
      }).probe();
      await db.patchConnection(pool, conn.id, {
        token_identity: probe.identity,
        capabilities: probe.capabilities,
        server_version: probe.serverVersion,
        probe_notes: probe.notes,
        status: "ok",
        last_error: null,
      });
    } catch (error) {
      const message = probeFailure(error).message;
      await db.patchConnection(pool, conn.id, {
        status: error instanceof ProviderAuthError ? "auth_failed" : "error",
        last_error: message,
      });
      throw probeFailure(error);
    }
    return c.json(
      toConnection(
        (await db.listConnections(pool)).find((x) => x.id === conn.id)!,
      ),
    );
  });

  app.post("/admin/connections/:id/discover", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    try {
      return c.json({
        repositories: await discoverRepositories(services, conn),
      });
    } catch (error) {
      throw probeFailure(error);
    }
  });

  /** Creates (or rotates) the webhook secret. The secret is shown once, here, and stored encrypted. */
  app.post("/admin/connections/:id/webhook-secret", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    const secret = randomToken(32);
    await db.patchConnection(pool, conn.id, {
      webhook_secret_enc: encryptSecret(secret, key),
    });
    await services.audit(c, {
      action: "integration.webhook.rotate",
      targetType: "connection",
      targetId: conn.id,
    });
    const setup: WebhookSetup = {
      url: `${new URL(services.config.PUBLIC_URL).origin}/webhooks/${conn.id}`,
      secret,
      events: WEBHOOK_EVENTS,
    };
    return c.json(setup);
  });

  app.delete("/admin/connections/:id/webhook-secret", async (c) => {
    requirePermission(c, "integrations.manage");
    const conn = await db.getConnection(pool, c.req.param("id"));
    if (!conn) throw new AppError("not_found", "Connection not found");
    await db.patchConnection(pool, conn.id, { webhook_secret_enc: null });
    await services.audit(c, {
      action: "integration.webhook.remove",
      targetType: "connection",
      targetId: conn.id,
    });
    return c.json({ ok: true });
  });

  app.get("/admin/repositories", async (c) => {
    requirePermission(c, "integrations.manage");
    return c.json({
      repositories: (
        await db.listAdminRepos(pool, c.req.query("connectionId"))
      ).map(toRepo),
    });
  });

  app.patch("/admin/repositories/:id", async (c) => {
    requirePermission(c, "integrations.manage");
    const repo = await db.getRepo(pool, c.req.param("id"));
    if (!repo) throw new AppError("not_found", "Repository not found");
    const patch = await readJson(c, RepositoryPatchSchema);
    // Giving a repository its primary division is what starts its sync, unless sync was explicitly turned off.
    if (
      patch.primaryDivisionId &&
      !repo.primary_division_id &&
      patch.syncEnabled === undefined
    )
      patch.syncEnabled = true;
    await db.patchRepo(pool, repo.id, patch);
    await services.audit(c, {
      action: "integration.repository.update",
      targetType: "repository",
      targetId: repo.id,
      before: {
        primary: repo.primary_division_id,
        watchers: repo.watcher_division_ids,
        sync: repo.sync_enabled,
      },
      after: patch,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/repositories/:id/sync", async (c) => {
    requirePermission(c, "integrations.manage");
    const queued = await db.requestSyncNow(pool, c.req.param("id"));
    if (!queued)
      throw new AppError(
        "conflict",
        "This repository was synced less than a minute ago, or syncing is off",
      );
    return c.json({ ok: true });
  });

  // ---- reading synced work ----
  async function visibleDivisionIds(
    c: Parameters<typeof requireAuth>[0],
    requested: string | undefined,
  ) {
    const auth = requireAuth(c);
    const divisions = await listDivisions(pool);
    const allowed = divisions
      .filter((d) => can(auth.grants, "division.view", { divisionId: d.id }))
      .map((d) => d.id);
    if (requested) {
      if (!allowed.includes(requested))
        throw new AppError(
          "forbidden",
          "You do not have access to this division",
          { permission: "division.view" },
        );
      return [requested];
    }
    return allowed;
  }

  app.get("/pull-requests", async (c) => {
    const q = ListQuerySchema.parse(c.req.query());
    const divisionIds = await visibleDivisionIds(c, q.division);
    return c.json(await db.listPulls(pool, { ...q, divisionIds }));
  });

  app.get("/issues", async (c) => {
    const q = ListQuerySchema.parse(c.req.query());
    const divisionIds = await visibleDivisionIds(c, q.division);
    return c.json(await db.listIssuesPage(pool, { ...q, divisionIds }));
  });

  return app;
}
