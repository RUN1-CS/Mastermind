import { createHmac, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { decryptSecret } from "../../crypto.ts";
import { notifySync, publishEvent } from "../../db/events.ts";
import {
  getConnection,
  recordWebhook,
  requestResync,
} from "../../db/integrations.ts";
import type { Services } from "../../services.ts";

export const WEBHOOK_EVENTS = [
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "issues",
  "issue_comment",
  "status",
  "check_run",
  "push",
  "repository",
];
const MAX_BODY_BYTES = 5 * 1024 * 1024;

interface HeaderReader {
  get(name: string): string | null;
}

/**
 * GitHub signs the raw body with HMAC-SHA256 (X-Hub-Signature-256: sha256=<hex>). Gitea sends the same
 * hex digest as X-Gitea-Signature (and newer versions also send the GitHub-style header). Compared in constant time.
 */
export function verifyWebhookSignature(
  headers: HeaderReader,
  body: Uint8Array,
  secret: string,
): boolean {
  const provided = [
    headers.get("x-hub-signature-256")?.replace(/^sha256=/, ""),
    headers.get("x-gitea-signature"),
  ].filter((v): v is string => !!v);
  if (provided.length === 0) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  return provided.some((hex) => {
    if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
    return timingSafeEqual(Buffer.from(hex, "hex"), expected);
  });
}

const UNAUTHORIZED = {
  error: { code: "unauthenticated", message: "Webhook rejected" },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Webhooks are a fast trigger, not a second source of truth: a verified delivery marks the affected
 * repository for an immediate re-read. A lost, repeated or out-of-order delivery therefore cannot corrupt
 * anything, and polling still catches whatever webhooks miss.
 */
export function webhookRoutes(services: Services) {
  const app = new Hono();
  const pool = services.pool;

  app.post("/webhooks/:connectionId", async (c) => {
    const length = Number(c.req.header("content-length") ?? 0);
    if (length > MAX_BODY_BYTES)
      return c.json(
        { error: { code: "validation_failed", message: "Payload too large" } },
        413,
      );
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (body.byteLength > MAX_BODY_BYTES)
      return c.json(
        { error: { code: "validation_failed", message: "Payload too large" } },
        413,
      );

    // An unknown connection and a bad signature look the same, so this endpoint reveals nothing about what exists.
    const id = c.req.param("connectionId");
    const conn = UUID.test(id) ? await getConnection(pool, id) : null;
    const secret = conn?.webhook_secret_enc
      ? decryptSecret(conn.webhook_secret_enc, services.config.MASTER_KEY)
      : null;
    if (
      !conn ||
      !secret ||
      !conn.enabled ||
      !verifyWebhookSignature(c.req.raw.headers, body, secret)
    ) {
      return c.json(UNAUTHORIZED, 401);
    }

    const event =
      c.req.header("x-github-event") ??
      c.req.header("x-gitea-event") ??
      "unknown";
    const delivery =
      c.req.header("x-github-delivery") ??
      c.req.header("x-gitea-delivery") ??
      `${event}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let repoExternalId: string | null = null;
    try {
      const payload = JSON.parse(new TextDecoder().decode(body)) as {
        repository?: { id?: number | string };
      };
      if (payload.repository?.id !== undefined)
        repoExternalId = String(payload.repository.id);
    } catch {
      return c.json(
        {
          error: { code: "validation_failed", message: "Payload is not JSON" },
        },
        400,
      );
    }

    const outcome =
      event === "ping" ? "ping" : repoExternalId ? "queued" : "ignored";
    if (
      !(await recordWebhook(pool, {
        connectionId: conn.id,
        deliveryId: delivery,
        event,
        repoExternalId,
        outcome,
      }))
    ) {
      return c.json({ status: "duplicate" });
    }
    await pool.query(
      "update connections set last_webhook_at = now() where id = $1",
      [conn.id],
    );
    if (event === "ping" || !repoExternalId) return c.json({ status: outcome });

    const repoId = await requestResync(pool, conn.id, repoExternalId);
    if (!repoId) return c.json({ status: "not_synced" }); // a repository nobody assigned to a division
    await notifySync(pool);
    await publishEvent(pool, { type: "sync.health", connectionId: conn.id });
    return c.json({ status: "queued" }, 202);
  });

  return app;
}
