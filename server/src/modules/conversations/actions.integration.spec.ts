import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimDueRepos } from "../../db/integrations.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";
import { discoveryPass, runRepo } from "../integrations/scheduler.ts";

// Real provider writes need a real Gitea (see scripts/seed-test-gitea.sh).
const giteaUrl = process.env["TEST_GITEA_URL"];
const giteaToken = process.env["TEST_GITEA_TOKEN"];

describe.skipIf(!TEST_DATABASE_URL || !giteaUrl || !giteaToken)(
  "actions and live status against a real Gitea",
  () => {
    let h: Awaited<ReturnType<typeof createHarness>>;
    let admin: string;
    let securityId: string;
    let prId: string;
    let issueId: string;
    const gitea = (path: string, init: RequestInit = {}) =>
      fetch(`${giteaUrl}/api/v1${path}`, {
        ...init,
        headers: {
          authorization: `token ${giteaToken}`,
          "content-type": "application/json",
        },
      });
    const resync = async () => {
      await h.pool.query("update repositories set next_sync_at = now()");
      for (const repo of await claimDueRepos(h.pool, 5))
        await runRepo(h.services, repo);
    };
    const thread = async (entityId: string) =>
      (
        await h.api(
          "GET",
          `/threads/${(await h.api("POST", "/threads", { cookie: admin, body: { entityId } })).body.thread.id}`,
          { cookie: admin },
        )
      ).body;

    beforeAll(async () => {
      // A second Gitea person who can be asked to review.
      const exists = await gitea("/users/reviewer");
      if (exists.status !== 200) {
        const created = await gitea("/admin/users", {
          method: "POST",
          body: JSON.stringify({
            username: "reviewer",
            email: "reviewer@example.com",
            password: "Rev1ewer-pass-123",
            must_change_password: false,
          }),
        });
        expect(created.status).toBe(201);
      }
      await gitea("/repos/acme/platform/collaborators/reviewer", {
        method: "PUT",
        body: JSON.stringify({ permission: "write" }),
      });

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
      await h.api("POST", "/admin/connections", {
        cookie: admin,
        body: {
          kind: "gitea",
          name: "Test Gitea",
          baseUrl: giteaUrl,
          token: giteaToken,
          writeToken: giteaToken,
          orgs: ["acme"],
        },
      });
      await discoveryPass(h.services);
      const platform = (
        (await h.api("GET", "/admin/repositories", { cookie: admin })).body
          .repositories as Array<{ id: string; fullName: string }>
      ).find((r) => r.fullName === "acme/platform")!;
      await h.api("PATCH", `/admin/repositories/${platform.id}`, {
        cookie: admin,
        body: { primaryDivisionId: securityId },
      });
      await resync();
      prId = (
        await h.api("GET", `/pull-requests?division=${securityId}`, {
          cookie: admin,
        })
      ).body.items[0].id;
      issueId = (
        await h.api("GET", `/issues?division=${securityId}&limit=50`, {
          cookie: admin,
        })
      ).body.items.find((i: { number: number }) => i.number === 2).id;
    });
    afterAll(async () => {
      // Put the shared Gitea back exactly as found.
      await gitea("/repos/acme/platform/pulls/1/requested_reviewers", {
        method: "DELETE",
        body: JSON.stringify({ reviewers: ["reviewer"] }),
      });
      await gitea("/repos/acme/platform/issues/2", {
        method: "PATCH",
        body: JSON.stringify({ assignees: [] }),
      });
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ state: "open", title: "Add feature A" }),
      });
      await h.close();
    });

    it("asks the provider for a review and the result appears in the app", async () => {
      const before = await thread(prId);
      expect(before.actions.requestReview).toBe("ok");
      const response = await h.api(
        "POST",
        `/entities/${prId}/actions/request-review`,
        { cookie: admin, body: { login: "reviewer" } },
      );
      expect(response.status).toBe(200);
      const onProvider = (await (
        await gitea("/repos/acme/platform/pulls/1")
      ).json()) as { requested_reviewers: Array<{ login: string }> };
      expect(onProvider.requested_reviewers.map((u) => u.login)).toContain(
        "reviewer",
      );
      await resync();
      const after = await h.api("GET", `/threads/${before.thread.id}`, {
        cookie: admin,
      });
      expect(
        after.body.entity.reviewers.some(
          (r: { person: { login: string }; state: string }) =>
            r.person.login === "reviewer" && r.state === "pending",
        ),
      ).toBe(true);
      expect(
        after.body.messages.some(
          (m: {
            system: { event: string; params: { login: string } } | null;
          }) =>
            m.system?.event === "review_requested" &&
            m.system.params.login === "reviewer",
        ),
      ).toBe(true);
    });

    it("shows the provider's own refusal in plain words", async () => {
      const response = await h.api(
        "POST",
        `/entities/${prId}/actions/request-review`,
        { cookie: admin, body: { login: "admin" } },
      ); // the author cannot review their own PR
      expect(response.status).toBe(422);
      expect(response.body.error.message).toMatch(/provider refused/i);
    });

    it("assigns an issue and keeps the existing assignees", async () => {
      const response = await h.api(
        "POST",
        `/entities/${issueId}/actions/assign`,
        { cookie: admin, body: { login: "reviewer" } },
      );
      expect(response.status).toBe(200);
      const issue = (await (
        await gitea("/repos/acme/platform/issues/2")
      ).json()) as { assignees: Array<{ login: string }> };
      expect(issue.assignees.map((u) => u.login)).toEqual(["reviewer"]);
      await h.api("POST", `/entities/${issueId}/actions/assign`, {
        cookie: admin,
        body: { login: "admin" },
      });
      const both = (await (
        await gitea("/repos/acme/platform/issues/2")
      ).json()) as { assignees: Array<{ login: string }> };
      expect(both.assignees.map((u) => u.login).sort()).toEqual([
        "admin",
        "reviewer",
      ]);
    });

    it("writes status changes into a thread as system messages, exactly once", async () => {
      const t = await thread(prId);
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ state: "closed" }),
      });
      await resync();
      await resync(); // a second pass with nothing new must not repeat the line
      let events = (
        await h.api("GET", `/threads/${t.thread.id}`, { cookie: admin })
      ).body.messages
        .map((m: { system: { event: string } | null }) => m.system?.event)
        .filter(Boolean);
      expect(events.filter((e: string) => e === "pr_closed")).toHaveLength(1);
      await gitea("/repos/acme/platform/pulls/1", {
        method: "PATCH",
        body: JSON.stringify({ state: "open" }),
      });
      await resync();
      events = (
        await h.api("GET", `/threads/${t.thread.id}`, { cookie: admin })
      ).body.messages
        .map((m: { system: { event: string } | null }) => m.system?.event)
        .filter(Boolean);
      expect(events).toContain("pr_reopened");
    });

    it("does not create threads for items nobody discussed", async () => {
      const { rows } = await h.pool.query(
        "select count(*)::int as n from threads",
      );
      expect(rows[0].n).toBe(1);
    });
  },
);
