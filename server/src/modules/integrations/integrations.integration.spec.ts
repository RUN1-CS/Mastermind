import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimDueRepos } from "../../db/integrations.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";
import { discoveryPass, runRepo } from "./scheduler.ts";

// Needs a real Gitea (see scripts/seed-test-gitea.sh) and a database:
//   TEST_GITEA_URL, TEST_GITEA_TOKEN, TEST_DATABASE_URL
const giteaUrl = process.env["TEST_GITEA_URL"];
const giteaToken = process.env["TEST_GITEA_TOKEN"];

describe.skipIf(!TEST_DATABASE_URL || !giteaUrl || !giteaToken)(
  "Gitea connection, discovery and sync (real server)",
  () => {
    let h: Awaited<ReturnType<typeof createHarness>>;
    let admin: string;
    let outsider: string;
    let security: { id: string; slug: string };
    let quality: { id: string };
    let connectionId: string;
    const gitea = (path: string, init: RequestInit = {}) =>
      fetch(`${giteaUrl}/api/v1${path}`, {
        ...init,
        headers: {
          authorization: `token ${giteaToken}`,
          "content-type": "application/json",
        },
      });

    type Repo = {
      id: string;
      fullName: string;
      syncEnabled: boolean;
      primaryDivisionId: string | null;
      openPullRequests: number;
      openIssues: number;
    };
    const repos = async () =>
      (await h.api("GET", "/admin/repositories", { cookie: admin })).body
        .repositories as Repo[];
    const syncAll = async () => {
      for (const repo of await claimDueRepos(h.pool, 10))
        await runRepo(h.services, repo);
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
      outsider = (
        await h.signIn({
          sub: "olly",
          email: "olly@example.com",
          email_verified: true,
          name: "Olly",
        })
      ).cookie;
      const ws = (await h.api("GET", "/workspace", { cookie: admin })).body
        .divisions as Array<{ id: string; key: string; slug: string }>;
      security = ws.find((d) => d.key === "security")!;
      quality = ws.find((d) => d.key === "quality")!;
      // Olly may only see the Quality division.
      const access = (await h.api("GET", "/admin/access", { cookie: admin }))
        .body;
      const olly = access.users.find(
        (u: { email: string }) => u.email === "olly@example.com",
      );
      const watcher = access.roles.find(
        (r: { key: string }) => r.key === "watcher",
      );
      const member = access.assignments.find(
        (a: { subjectId: string }) => a.subjectId === olly.id,
      );
      await h.api("DELETE", `/admin/assignments/${member.id}`, {
        cookie: admin,
      });
      await h.api("POST", "/admin/assignments", {
        cookie: admin,
        body: {
          subjectType: "user",
          subjectId: olly.id,
          roleId: watcher.id,
          scope: { type: "division", id: quality.id },
        },
      });
    });
    const createdIssues: number[] = [];
    afterAll(async () => {
      // This test changes a shared server, so put it back exactly as found.
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ title: "Add feature A" }),
      });
      for (const n of createdIssues)
        await gitea(`/repos/acme/platform/issues/${n}`, { method: "DELETE" });
      await h.close();
    });

    it("refuses a bad token and stores nothing", async () => {
      const response = await h.api("POST", "/admin/connections", {
        cookie: admin,
        body: { kind: "gitea", name: "Bad", baseUrl: giteaUrl, token: "nope" },
      });
      expect(response.status).toBe(422);
      expect(response.body.error.message).toMatch(/rejected this token/);
      expect(
        (await h.api("GET", "/admin/connections", { cookie: admin })).body
          .connections,
      ).toEqual([]);
    });

    it("probes honestly, encrypts the token and never returns it", async () => {
      const response = await h.api("POST", "/admin/connections", {
        cookie: admin,
        body: {
          kind: "gitea",
          name: "Test Gitea",
          baseUrl: giteaUrl,
          token: giteaToken,
        },
      });
      expect(response.status).toBe(201);
      connectionId = response.body.id;
      expect(response.body).toMatchObject({
        tokenIdentity: "admin",
        hasToken: true,
        status: "ok",
      });
      expect(response.body.capabilities).toMatchObject({
        supportsReviewRequestsApi: true,
        supportsWorkflowCheckRuns: false,
        supportsNativeSecurityAlerts: false,
      });
      expect(JSON.stringify(response.body)).not.toContain(giteaToken);
      const stored = await h.pool.query("select token_enc from connections");
      expect(stored.rows[0].token_enc.startsWith("v1:")).toBe(true);
      expect(stored.rows[0].token_enc).not.toContain(giteaToken);
      const audit = await h.pool.query(
        "select count(*)::int as n from audit_log where after::text like $1",
        [`%${giteaToken}%`],
      );
      expect(audit.rows[0].n).toBe(0);
    });

    it("discovers repositories but does not sync them until a division is assigned", async () => {
      await discoveryPass(h.services);
      const list = await repos();
      expect(list.map((r) => r.fullName)).toEqual([
        "acme/platform",
        "acme/secret-infra",
      ]);
      expect(
        list.every((r) => !r.syncEnabled && r.primaryDivisionId === null),
      ).toBe(true);
      await syncAll();
      const none = await h.api(
        "GET",
        `/pull-requests?division=${security.id}`,
        { cookie: admin },
      );
      expect(none.body.items).toEqual([]);
    });

    it("syncs pull requests with diff size, reviews, checks, labels and linked issues once assigned", async () => {
      const platform = (await repos()).find(
        (r) => r.fullName === "acme/platform",
      )!;
      expect(
        (
          await h.api("PATCH", `/admin/repositories/${platform.id}`, {
            cookie: admin,
            body: { primaryDivisionId: security.id },
          })
        ).status,
      ).toBe(200);
      await syncAll();
      const { body } = await h.api(
        "GET",
        `/pull-requests?division=${security.id}`,
        { cookie: admin },
      );
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        number: 1,
        title: "Add feature A",
        state: "open",
        labels: ["security"],
        milestone: "v1.0",
        additions: 1,
        deletions: 0,
        changedFiles: 1,
        checksSummary: { total: 2, passing: 1, failing: 1, pending: 0 },
        repository: { fullName: "acme/platform", provider: "gitea" },
      });
      expect(body.items[0].reviewers[0]).toMatchObject({ state: "commented" });
      expect(body.items[0].id).toMatch(/^gitea:[0-9a-f]{8}-1:1$/);
      expect(body.items[0].linkedIssueIds[0]).toMatch(
        /^gitea:[0-9a-f]{8}-1:1$/,
      );
      expect(body.counts).toEqual({ open: 1, total: 1 });
      expect(body.providers).toEqual([
        {
          provider: "gitea",
          capabilities: expect.objectContaining({
            supportsWorkflowCheckRuns: false,
          }),
        },
      ]);
      expect(body.lastSyncedAt).not.toBeNull();
    });

    it("syncs issues, excludes pull requests, and pages with a stable cursor", async () => {
      const first = await h.api(
        "GET",
        `/issues?division=${security.id}&limit=2`,
        { cookie: admin },
      );
      expect(first.body.items).toHaveLength(2);
      expect(first.body.nextCursor).not.toBeNull();
      const second = await h.api(
        "GET",
        `/issues?division=${security.id}&limit=2&cursor=${first.body.nextCursor}`,
        { cookie: admin },
      );
      expect(second.body.items).toHaveLength(1);
      expect(second.body.nextCursor).toBeNull();
      const numbers = [...first.body.items, ...second.body.items]
        .map((i: { number: number }) => i.number)
        .sort();
      expect(numbers).toEqual([2, 3, 4]);
      expect(first.body.items[0]).toMatchObject({
        labels: ["bug"],
        kind: "bug",
      });
    });

    it("filters by provider, state, text and label", async () => {
      const base = `/pull-requests?division=${security.id}`;
      expect(
        (await h.api("GET", `${base}&provider=github`, { cookie: admin })).body
          .items,
      ).toHaveLength(0);
      expect(
        (
          await h.api("GET", `${base}&provider=gitea&state=open`, {
            cookie: admin,
          })
        ).body.items,
      ).toHaveLength(1);
      expect(
        (await h.api("GET", `${base}&state=merged`, { cookie: admin })).body
          .items,
      ).toHaveLength(0);
      expect(
        (await h.api("GET", `${base}&q=feature`, { cookie: admin })).body.items,
      ).toHaveLength(1);
      expect(
        (await h.api("GET", `${base}&q=zzz`, { cookie: admin })).body.items,
      ).toHaveLength(0);
      expect(
        (await h.api("GET", `${base}&label=security`, { cookie: admin })).body
          .items,
      ).toHaveLength(1);
      expect(
        (await h.api("GET", `${base}&q=%25`, { cookie: admin })).body.items,
      ).toHaveLength(0); // wildcards are matched literally
    });

    it("only shows work to people who can see the owning division", async () => {
      expect(
        (
          await h.api("GET", `/pull-requests?division=${security.id}`, {
            cookie: outsider,
          })
        ).status,
      ).toBe(403);
      const all = await h.api("GET", "/pull-requests", { cookie: outsider });
      expect(all.status).toBe(200);
      expect(all.body.items).toEqual([]);
      const asWatcher = await h.api("GET", "/issues", { cookie: admin });
      expect(asWatcher.body.items.length).toBe(3);
    });

    it("shows a repository to a watching division too", async () => {
      const platform = (await repos()).find(
        (r) => r.fullName === "acme/platform",
      )!;
      await h.api("PATCH", `/admin/repositories/${platform.id}`, {
        cookie: admin,
        body: { watcherDivisionIds: [quality.id] },
      });
      const seen = await h.api("GET", `/pull-requests?division=${quality.id}`, {
        cookie: outsider,
      });
      expect(seen.body.items).toHaveLength(1);
    });

    it("picks up changes incrementally without duplicating anything", async () => {
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ title: "Add feature A (renamed)" }),
      });
      const created = (await (
        await gitea("/repos/acme/platform/issues", {
          method: "POST",
          body: JSON.stringify({ title: "Fresh issue" }),
        })
      ).json()) as { number: number };
      createdIssues.push(created.number);
      await h.pool.query("update repositories set next_sync_at = now()");
      await syncAll();
      const prs = await h.api("GET", `/pull-requests?division=${security.id}`, {
        cookie: admin,
      });
      expect(prs.body.items).toHaveLength(1);
      expect(prs.body.items[0].title).toBe("Add feature A (renamed)");
      const issues = await h.api(
        "GET",
        `/issues?division=${security.id}&limit=50`,
        { cookie: admin },
      );
      expect(
        issues.body.items.map((i: { title: string }) => i.title),
      ).toContain("Fresh issue");
      expect(issues.body.items).toHaveLength(4);
    });

    it("pauses on a rejected token instead of retrying forever", async () => {
      await h.pool.query(
        `update connections set token_enc = (select token_enc from connections limit 1)`,
      );
      const { encryptSecret } = await import("../../crypto.ts");
      await h.pool.query("update connections set token_enc = $1", [
        encryptSecret("revoked-token", h.services.config.MASTER_KEY),
      ]);
      await h.pool.query("update repositories set next_sync_at = now()");
      await syncAll();
      const list = (await h.api("GET", "/admin/connections", { cookie: admin }))
        .body.connections;
      expect(list[0].status).toBe("auth_failed");
      await h.pool.query("update repositories set next_sync_at = now()");
      expect(await claimDueRepos(h.pool, 10)).toEqual([]); // nothing is attempted while the connection is in this state
      const fixed = await h.api("PATCH", `/admin/connections/${connectionId}`, {
        cookie: admin,
        body: { token: giteaToken },
      });
      expect(fixed.status).toBe(200);
      expect(fixed.body.status).toBe("ok");
    });

    it("keeps the previous data when the provider cannot be reached", async () => {
      await h.pool.query(
        `update connections set base_url = 'http://127.0.0.1:9'`,
      );
      await h.pool.query("update repositories set next_sync_at = now()");
      await syncAll();
      const repo = (await repos()).find((r) => r.fullName === "acme/platform")!;
      expect(repo.openPullRequests).toBe(1);
      const row = await h.pool.query(
        "select last_error, sync_attempts, next_sync_at > now() as later from repositories where sync_enabled",
      );
      expect(row.rows[0].later).toBe(true);
      expect(row.rows[0].sync_attempts).toBeGreaterThan(0);
      expect(row.rows[0].last_error).toMatch(/Could not reach/);
    });
  },
);
