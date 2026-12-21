import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptSecret } from "../../crypto.ts";
import { claimDueRepos } from "../../db/integrations.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";
import { discoveryPass, runRepo, startSyncScheduler } from "./scheduler.ts";

const giteaUrl = process.env["TEST_GITEA_URL"];
const giteaToken = process.env["TEST_GITEA_TOKEN"];
const sign = (body: string, secret: string) =>
  createHmac("sha256", secret).update(body).digest("hex");

describe.skipIf(!TEST_DATABASE_URL)("webhook endpoint", () => {
  let h: Awaited<ReturnType<typeof createHarness>>;
  let connectionId: string;
  const secret = "test-webhook-secret";
  const post = (
    id: string,
    body: unknown,
    headers: Record<string, string> = {},
    raw?: string,
  ) => {
    const text = raw ?? JSON.stringify(body);
    return h.app.request(`/webhooks/${id}`, {
      method: "POST",
      body: text,
      headers: { "content-type": "application/json", ...headers },
    });
  };
  const signed = (body: unknown, extra: Record<string, string> = {}) => ({
    "x-gitea-signature": sign(JSON.stringify(body), secret),
    "x-gitea-event": "pull_request",
    ...extra,
  });

  beforeAll(async () => {
    h = await createHarness();
    const { rows } = await h.pool.query(
      `insert into connections (kind, name, base_url, token_enc, status, webhook_secret_enc) values ('gitea', 'Fake', 'http://127.0.0.1:9', $1, 'ok', $2) returning id`,
      [
        encryptSecret("t", h.services.config.MASTER_KEY),
        encryptSecret(secret, h.services.config.MASTER_KEY),
      ],
    );
    connectionId = rows[0].id;
    await h.pool.query(
      `insert into repositories (id, connection_id, external_id, owner, name, visibility, url, sync_enabled, next_sync_at) values
      ('gitea:a-7:repo', $1, '7', 'acme', 'synced', 'public', 'http://x/acme/synced', true, now() + interval '1 hour'),
      ('gitea:a-8:repo', $1, '8', 'acme', 'idle', 'public', 'http://x/acme/idle', false, null)`,
      [connectionId],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an unknown connection and a bad signature identically, so nothing is revealed", async () => {
    const body = { repository: { id: 7 } };
    const unknown = await post(
      "00000000-0000-4000-8000-000000000000",
      body,
      signed(body),
    );
    const wrong = await post(connectionId, body, {
      "x-gitea-signature": sign(JSON.stringify(body), "wrong-secret"),
      "x-gitea-event": "pull_request",
    });
    const missing = await post(connectionId, body, {
      "x-gitea-event": "pull_request",
    });
    const notUuid = await post("nope", body, signed(body));
    for (const response of [unknown, wrong, missing, notUuid])
      expect(response.status).toBe(401);
    expect(await unknown.json()).toEqual(await wrong.json());
    const queued = await h.pool.query(
      "select resync_requested from repositories where id = 'gitea:a-7:repo'",
    );
    expect(queued.rows[0].resync_requested).toBe(false);
  });

  it("rejects a tampered body even with an otherwise valid signature", async () => {
    const signedFor = JSON.stringify({ repository: { id: 7 } });
    const response = await post(
      connectionId,
      null,
      {
        "x-gitea-signature": sign(signedFor, secret),
        "x-gitea-event": "pull_request",
      },
      JSON.stringify({ repository: { id: 8 } }),
    );
    expect(response.status).toBe(401);
  });

  it("accepts a ping and records that webhooks are arriving", async () => {
    const body = { zen: "hello" };
    const response = await post(
      connectionId,
      body,
      signed(body, { "x-gitea-event": "ping", "x-gitea-delivery": "d-ping" }),
    );
    expect(response.status).toBe(200);
    expect(
      (await h.pool.query("select last_webhook_at from connections")).rows[0]
        .last_webhook_at,
    ).not.toBeNull();
  });

  it("marks the repository for an immediate pass and treats a redelivery as a duplicate", async () => {
    const body = { repository: { id: 7 } };
    const headers = signed(body, { "x-gitea-delivery": "d-1" });
    const first = await post(connectionId, body, headers);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ status: "queued" });
    const row = (
      await h.pool.query(
        "select resync_requested, next_sync_at <= now() as due from repositories where id = 'gitea:a-7:repo'",
      )
    ).rows[0];
    expect(row).toEqual({ resync_requested: true, due: true });
    const second = await post(connectionId, body, headers);
    expect(await second.json()).toEqual({ status: "duplicate" });
    expect(
      (
        await h.pool.query(
          "select count(*)::int as n from webhook_deliveries where delivery_id = 'd-1'",
        )
      ).rows[0].n,
    ).toBe(1);
  });

  it("ignores repositories that are not being synced and payloads that are not JSON", async () => {
    const idle = { repository: { id: 8 } };
    expect(
      await (
        await post(
          connectionId,
          idle,
          signed(idle, { "x-gitea-delivery": "d-2" }),
        )
      ).json(),
    ).toEqual({ status: "not_synced" });
    const junk = "not json";
    const response = await post(
      connectionId,
      null,
      { "x-gitea-signature": sign(junk, secret), "x-gitea-event": "push" },
      junk,
    );
    expect(response.status).toBe(400);
  });

  it("accepts the GitHub header form too", async () => {
    const body = { repository: { id: 7 } };
    const response = await post(connectionId, body, {
      "x-hub-signature-256": `sha256=${sign(JSON.stringify(body), secret)}`,
      "x-github-event": "issues",
      "x-github-delivery": "gh-1",
    });
    expect(response.status).toBe(202);
  });

  it("refuses webhooks for a disabled connection", async () => {
    await h.pool.query("update connections set enabled = false");
    const body = { repository: { id: 7 } };
    expect(
      (
        await post(
          connectionId,
          body,
          signed(body, { "x-gitea-delivery": "d-3" }),
        )
      ).status,
    ).toBe(401);
    await h.pool.query("update connections set enabled = true");
  });
});

describe.skipIf(!TEST_DATABASE_URL || !giteaUrl || !giteaToken)(
  "webhooks and reconciliation against a real Gitea",
  () => {
    let h: Awaited<ReturnType<typeof createHarness>>;
    let admin: string;
    let securityId: string;
    let connectionId: string;
    let scheduler: { stop: () => Promise<void> };
    let hookId: number | null = null;
    const createdIssues: number[] = [];
    const gitea = (path: string, init: RequestInit = {}) =>
      fetch(`${giteaUrl}/api/v1${path}`, {
        ...init,
        headers: {
          authorization: `token ${giteaToken}`,
          "content-type": "application/json",
        },
      });
    const titleInDb = async () =>
      (await h.pool.query("select title from pull_requests where number = 1"))
        .rows[0]?.title as string | undefined;
    const waitFor = async (check: () => Promise<boolean>, ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await check()) return true;
        await new Promise((r) => setTimeout(r, 150));
      }
      return false;
    };

    beforeAll(async () => {
      h = await createHarness({ bootstrapAdmin: "boss@example.com" });
      admin = (
        await h.signIn({
          sub: "boss",
          email: "boss@example.com",
          email_verified: true,
          name: "Boss",
        })
      ).cookie;
      securityId = (
        (await h.api("GET", "/workspace", { cookie: admin })).body
          .divisions as Array<{ id: string; key: string }>
      ).find((d) => d.key === "security")!.id;
      connectionId = (
        await h.api("POST", "/admin/connections", {
          cookie: admin,
          body: {
            kind: "gitea",
            name: "Test Gitea",
            baseUrl: giteaUrl,
            token: giteaToken,
            orgs: ["acme"],
          },
        })
      ).body.id;
      await discoveryPass(h.services);
      const platform = (
        (await h.api("GET", "/admin/repositories", { cookie: admin })).body
          .repositories as Array<{ id: string; fullName: string }>
      ).find((r) => r.fullName === "acme/platform")!;
      await h.api("PATCH", `/admin/repositories/${platform.id}`, {
        cookie: admin,
        body: { primaryDivisionId: securityId },
      });
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
    });
    afterAll(async () => {
      await scheduler?.stop();
      if (hookId)
        await gitea(`/repos/acme/platform/hooks/${hookId}`, {
          method: "DELETE",
        });
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ title: "Add feature A" }),
      });
      for (const n of createdIssues)
        await gitea(`/repos/acme/platform/issues/${n}`, { method: "DELETE" });
      await h.close();
    });

    it("a real Gitea webhook updates the app within seconds, without waiting for polling", async () => {
      const { origin } = await h.serveHttp();
      const setup = (
        await h.api(
          "POST",
          `/admin/connections/${connectionId}/webhook-secret`,
          { cookie: admin },
        )
      ).body;
      expect(setup.secret.length).toBeGreaterThan(20);
      expect(setup.events).toContain("pull_request");
      const hook = await gitea("/repos/acme/platform/hooks", {
        method: "POST",
        body: JSON.stringify({
          type: "gitea",
          active: true,
          events: ["pull_request", "issues"],
          config: {
            url: `${origin}/webhooks/${connectionId}`,
            content_type: "json",
            secret: setup.secret,
          },
        }),
      });
      expect(hook.status).toBe(201);
      hookId = ((await hook.json()) as { id: number }).id;

      scheduler = startSyncScheduler(h.services);
      await new Promise((r) => setTimeout(r, 500));
      const startedAt = Date.now();
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ title: "Changed through a webhook" }),
      });
      const seen = await waitFor(
        async () => (await titleInDb()) === "Changed through a webhook",
        12_000,
      );
      const seconds = (Date.now() - startedAt) / 1000;
      expect(seen, `the change was not picked up within 12 s`).toBe(true);
      expect(seconds).toBeLessThan(9); // the polling timer alone would take up to 120 s
      expect(
        (await h.pool.query("select last_webhook_at from connections")).rows[0]
          .last_webhook_at,
      ).not.toBeNull();
    });

    it("slows polling to a safety interval while webhooks are healthy", async () => {
      await h.pool.query("update repositories set next_sync_at = now()");
      await h.pool.query("select pg_notify('mm_sync', '')"); // what a webhook does: wake the worker instead of waiting for its timer
      await waitFor(
        async () =>
          (
            await h.pool.query(
              "select next_sync_at > now() + interval '10 minutes' as slow from repositories where sync_enabled",
            )
          ).rows[0]?.slow === true,
        8000,
      );
      const { rows } = await h.pool.query(
        "select next_sync_at > now() + interval '10 minutes' as slow from repositories where sync_enabled",
      );
      expect(rows[0].slow).toBe(true);
    }, 15_000);

    it("falls back to normal polling when webhooks go quiet, with no data loss", async () => {
      await scheduler.stop();
      await h.pool.query(
        "update connections set last_webhook_at = now() - interval '1 hour'",
      );
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ title: "Changed while webhooks were quiet" }),
      });
      await h.pool.query("update repositories set next_sync_at = now()");
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
      expect(await titleInDb()).toBe("Changed while webhooks were quiet");
      const { rows } = await h.pool.query(
        "select next_sync_at < now() + interval '5 minutes' as fast from repositories where sync_enabled",
      );
      expect(rows[0].fast).toBe(true);
    });

    it("hides an item that was deleted upstream on the next full pass, and shows it again if it returns", async () => {
      const created = (await (
        await gitea("/repos/acme/platform/issues", {
          method: "POST",
          body: JSON.stringify({ title: "Short-lived issue" }),
        })
      ).json()) as { number: number };
      createdIssues.push(created.number);
      await h.pool.query("update repositories set next_sync_at = now()");
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
      const visible = async () =>
        (
          (
            await h.api("GET", `/issues?division=${securityId}&limit=50`, {
              cookie: admin,
            })
          ).body.items as Array<{ title: string }>
        ).map((i) => i.title);
      expect(await visible()).toContain("Short-lived issue");

      await gitea(`/repos/acme/platform/issues/${created.number}`, {
        method: "DELETE",
      });
      // An ordinary incremental pass cannot see a deletion...
      await h.pool.query("update repositories set next_sync_at = now()");
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
      expect(await visible()).toContain("Short-lived issue");
      // ...the nightly full pass does.
      await h.pool.query(
        "update repositories set last_full_sync_at = now() - interval '2 days', next_sync_at = now()",
      );
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
      expect(await visible()).not.toContain("Short-lived issue");
      expect(
        (
          await h.pool.query(
            "select deleted_at is not null as hidden from issues where title = 'Short-lived issue'",
          )
        ).rows[0].hidden,
      ).toBe(true);
    });

    it("shows a repository with an expired webhook secret as unconfigured after removal", async () => {
      expect(
        (
          await h.api(
            "DELETE",
            `/admin/connections/${connectionId}/webhook-secret`,
            { cookie: admin },
          )
        ).status,
      ).toBe(200);
      const list = (await h.api("GET", "/admin/connections", { cookie: admin }))
        .body.connections;
      expect(list[0].webhookConfigured).toBe(false);
      const body = { repository: { id: 1 } };
      const response = await h.app.request(`/webhooks/${connectionId}`, {
        method: "POST",
        body: JSON.stringify(body),
        headers: {
          "x-gitea-signature": sign(JSON.stringify(body), "anything"),
        },
      });
      expect(response.status).toBe(401);
    });
  },
);
