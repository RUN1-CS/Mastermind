import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChain } from "../../db/audit.ts";
import { encryptSecret } from "../../crypto.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";

describe.skipIf(!TEST_DATABASE_URL)(
  "channels, threads, marks and sharing",
  () => {
    let h: Awaited<ReturnType<typeof createHarness>>;
    let admin: string, security: string, quality: string, watcher: string;
    let securityId: string, qualityId: string;
    let secChannel: { id: string },
      qaChannel: { id: string },
      announce: { id: string },
      adminChannel: { id: string };
    let prId: string;

    const idOf = async (cookie: string) =>
      (await h.api("GET", "/me", { cookie })).body.user.id as string;
    const grant = async (
      userCookie: string,
      roleKey: string,
      scope: { type: "org" | "division"; id: string | null },
      dropDefault = true,
    ) => {
      const access = (await h.api("GET", "/admin/access", { cookie: admin }))
        .body;
      const userId = await idOf(userCookie);
      if (dropDefault)
        for (const a of access.assignments.filter(
          (x: { subjectId: string }) => x.subjectId === userId,
        ))
          await h.api("DELETE", `/admin/assignments/${a.id}`, {
            cookie: admin,
          });
      const role = access.roles.find((r: { key: string }) => r.key === roleKey);
      await h.api("POST", "/admin/assignments", {
        cookie: admin,
        body: {
          subjectType: "user",
          subjectId: userId,
          roleId: role.id,
          scope,
        },
      });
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
      security = (
        await h.signIn({
          sub: "sam",
          email: "sam@example.com",
          email_verified: true,
          name: "Sam",
        })
      ).cookie;
      quality = (
        await h.signIn({
          sub: "quinn",
          email: "quinn@example.com",
          email_verified: true,
          name: "Quinn",
        })
      ).cookie;
      watcher = (
        await h.signIn({
          sub: "wes",
          email: "wes@example.com",
          email_verified: true,
          name: "Wes",
        })
      ).cookie;
      const ws = (await h.api("GET", "/workspace", { cookie: admin })).body;
      securityId = ws.divisions.find(
        (d: { key: string }) => d.key === "security",
      ).id;
      qualityId = ws.divisions.find(
        (d: { key: string }) => d.key === "quality",
      ).id;
      const chan = (slug: string) =>
        ws.channels.find((c: { slug: string }) => c.slug === slug);
      secChannel = chan("vuln-and-sla");
      qaChannel = chan("defect-triage");
      announce = chan("admin-announcements-en-ja");
      adminChannel = chan("admin-integrations-and-sync");
      await grant(security, "member", { type: "division", id: securityId });
      await grant(quality, "member", { type: "division", id: qualityId });
      await grant(watcher, "watcher", { type: "org", id: null });

      // A synced pull request owned by the Security division, without needing a real provider.
      const key = encryptSecret("t", h.services.config.MASTER_KEY);
      const conn = (
        await h.pool.query(
          `insert into connections (kind, name, base_url, token_enc, write_token_enc, status, capabilities) values ('gitea','Fake','http://127.0.0.1:9',$1,$1,'ok',$2) returning id`,
          [
            key,
            JSON.stringify({
              supportsReviewRequestsApi: true,
              supportsNativeSecurityAlerts: false,
              supportsWorkflowCheckRuns: false,
              supportsGraphqlSearch: false,
            }),
          ],
        )
      ).rows[0].id;
      await h.pool.query(
        `insert into repositories (id, connection_id, external_id, owner, name, visibility, url, sync_enabled, primary_division_id) values ('gitea:f-1:repo', $1, '1', 'acme', 'vault', 'private', 'http://x/acme/vault', true, $2)`,
        [conn, securityId],
      );
      prId = "gitea:f-1:5";
      await h.pool.query(
        `insert into pull_requests (id, repo_id, number, title, author, state, url, created_at, updated_at) values ($1,'gitea:f-1:repo',5,'Rotate keys','{"login":"sam","displayName":null,"avatarUrl":null}','open','http://x/pr/5', now(), now())`,
        [prId],
      );
    });
    afterAll(async () => {
      await h.close();
    });

    it("lets people post in channels they can see, and only there", async () => {
      const ok = await h.api("POST", `/channels/${secChannel.id}/messages`, {
        cookie: security,
        body: { body: "Heads up: **rotation** tonight" },
      });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({
        body: "Heads up: **rotation** tonight",
        author: { displayName: "Sam" },
        mark: null,
      });
      expect(
        (
          await h.api("POST", `/channels/${secChannel.id}/messages`, {
            cookie: quality,
            body: { body: "hi" },
          })
        ).status,
      ).toBe(404); // cannot even see it
      expect(
        (
          await h.api("POST", `/channels/${secChannel.id}/messages`, {
            cookie: watcher,
            body: { body: "hi" },
          })
        ).status,
      ).toBe(403); // can see, may not post
      expect(
        (
          await h.api("POST", `/channels/${secChannel.id}/messages`, {
            cookie: security,
            body: { body: "   " },
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await h.api("GET", `/channels/${adminChannel.id}/feed`, {
            cookie: security,
          })
        ).status,
      ).toBe(404);
    });

    it("reserves announcement channels for people who may publish", async () => {
      expect(
        (
          await h.api("POST", `/channels/${announce.id}/messages`, {
            cookie: security,
            body: { body: "hello all" },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await h.api("POST", `/channels/${announce.id}/messages`, {
            cookie: admin,
            body: { body: "Maintenance window / 保守作業" },
          })
        ).status,
      ).toBe(201);
      const feed = await h.api("GET", `/channels/${announce.id}/feed`, {
        cookie: watcher,
      });
      expect(feed.body.items).toHaveLength(1);
      expect(feed.body.canPost).toBe(false);
    });

    it("pages a channel feed newest first", async () => {
      for (let i = 1; i <= 5; i++)
        await h.api("POST", `/channels/${qaChannel.id}/messages`, {
          cookie: quality,
          body: { body: `note ${i}` },
        });
      const first = await h.api(
        "GET",
        `/channels/${qaChannel.id}/feed?limit=3`,
        { cookie: quality },
      );
      expect(
        first.body.items.map(
          (i: { message: { body: string } }) => i.message.body,
        ),
      ).toEqual(["note 5", "note 4", "note 3"]);
      const rest = await h.api(
        "GET",
        `/channels/${qaChannel.id}/feed?limit=3&before=${encodeURIComponent(first.body.nextBefore)}`,
        { cookie: quality },
      );
      expect(
        rest.body.items.map(
          (i: { message: { body: string } }) => i.message.body,
        ),
      ).toEqual(["note 2", "note 1"]);
      expect(rest.body.nextBefore).toBeNull();
    });

    it("keeps exactly one thread per pull request, even when two people start it at once", async () => {
      const [a, b] = await Promise.all([
        h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        }),
        h.api("POST", "/threads", { cookie: admin, body: { entityId: prId } }),
      ]);
      expect(a.status).toBe(201);
      expect(a.body.thread.id).toBe(b.body.thread.id);
      expect(a.body.thread).toMatchObject({
        kind: "entity",
        title: "Rotate keys",
        entityKind: "pull_request",
      });
      expect(a.body.entity).toMatchObject({
        number: 5,
        entityKind: "pull_request",
      });
      const { rows } = await h.pool.query(
        "select count(*)::int as n from threads where entity_id = $1",
        [prId],
      );
      expect(rows[0].n).toBe(1);
    });

    it("hides a thread from people who cannot see its pull request", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: quality }))
          .status,
      ).toBe(404);
      expect(
        (
          await h.api("POST", "/threads", {
            cookie: quality,
            body: { entityId: prId },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/messages`, {
            cookie: quality,
            body: { body: "let me in" },
          })
        ).status,
      ).toBe(404);
    });

    it("lets a division member reply and a watcher read but not reply", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/messages`, {
            cookie: security,
            body: { body: "Looks right to me" },
          })
        ).status,
      ).toBe(201);
      const asWatcher = await h.api("GET", `/threads/${thread.id}`, {
        cookie: watcher,
      });
      expect(asWatcher.status).toBe(200);
      expect(asWatcher.body.canPost).toBe(false);
      expect(asWatcher.body.messages.at(-1).body).toBe("Looks right to me");
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/messages`, {
            cookie: watcher,
            body: { body: "hm" },
          })
        ).status,
      ).toBe(403);
    });

    it("shares one thread into another division channel without copying it", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/share`, {
            cookie: security,
            body: { channelId: qaChannel.id },
          })
        ).status,
      ).toBe(404); // Sam cannot even see Quality's channel, so it is not revealed
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/share`, {
            cookie: admin,
            body: { channelId: qaChannel.id },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/share`, {
            cookie: admin,
            body: { channelId: qaChannel.id },
          })
        ).status,
      ).toBe(409);

      const seen = await h.api("GET", `/threads/${thread.id}`, {
        cookie: quality,
      });
      expect(seen.status).toBe(200);
      expect(seen.body.entity).toBeNull(); // sharing shows the conversation, not the repository's details
      expect(seen.body.canPost).toBe(true); // Quinn may post in the channel it was shared into
      await h.api("POST", `/threads/${thread.id}/messages`, {
        cookie: quality,
        body: { body: "QA here: needs a regression test" },
      });
      const original = await h.api("GET", `/threads/${thread.id}`, {
        cookie: security,
      });
      expect(
        original.body.messages.map(
          (m: { body: string; system: unknown }) => m.body,
        ),
      ).toContain("QA here: needs a regression test");
      expect(
        original.body.messages.some(
          (m: { system: { event: string } | null }) =>
            m.system?.event === "shared",
        ),
      ).toBe(true);

      const feed = await h.api("GET", `/channels/${qaChannel.id}/feed`, {
        cookie: quality,
      });
      const card = feed.body.items.find(
        (i: { type: string }) => i.type === "thread",
      );
      expect(card.thread.id).toBe(thread.id);
      const { rows } = await h.pool.query(
        "select count(*)::int as n from threads where entity_id = $1",
        [prId],
      );
      expect(rows[0].n).toBe(1);
    });

    it("records decisions permanently: no second mark, no removal, no edit of the record", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      const reply = (
        await h.api("POST", `/threads/${thread.id}/messages`, {
          cookie: security,
          body: { body: "Decision: ship the rotation on Friday." },
        })
      ).body;
      const marked = await h.api("POST", `/messages/${reply.id}/mark`, {
        cookie: security,
        body: { mark: "decision" },
      });
      expect(marked.status).toBe(200);
      expect(marked.body).toMatchObject({ mark: "decision", markedBy: "Sam" });
      expect(
        (
          await h.api("POST", `/messages/${reply.id}/mark`, {
            cookie: security,
            body: { mark: "resolution" },
          })
        ).status,
      ).toBe(409);
      const removal = await h.api("DELETE", `/messages/${reply.id}`, {
        cookie: security,
      });
      expect(removal.status).toBe(409);
      expect(
        (
          await h.pool.query(
            "select summary from decisions where message_id = $1",
            [reply.id],
          )
        ).rows[0].summary,
      ).toBe("Decision: ship the rotation on Friday.");
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: security })).body
          .thread,
      ).toMatchObject({ decisionCount: 1 });
      await expect(
        h.pool.query("delete from messages where id = $1", [reply.id]),
      ).rejects.toThrow(); // the database refuses too
      expect(
        (
          await h.api("POST", `/messages/${reply.id}/mark`, {
            cookie: watcher,
            body: { mark: "resolution" },
          })
        ).status,
      ).toBe(403);
    });

    it("marks a resolution, and lets people remove only their own unmarked messages", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      const mine = (
        await h.api("POST", `/threads/${thread.id}/messages`, {
          cookie: security,
          body: { body: "typo here" },
        })
      ).body;
      expect(
        (await h.api("DELETE", `/messages/${mine.id}`, { cookie: admin }))
          .status,
      ).toBe(200); // an Org Admin may moderate
      const gone = (
        await h.api("GET", `/threads/${thread.id}`, { cookie: security })
      ).body.messages.find((m: { id: string }) => m.id === mine.id);
      expect(gone).toMatchObject({ deleted: true, body: "" });
      const other = (
        await h.api("POST", `/threads/${thread.id}/messages`, {
          cookie: admin,
          body: { body: "Fixed in the next release." },
        })
      ).body;
      expect(
        (await h.api("DELETE", `/messages/${other.id}`, { cookie: security }))
          .status,
      ).toBe(403);
      expect(
        (
          await h.api("POST", `/messages/${other.id}/mark`, {
            cookie: security,
            body: { mark: "resolution" },
          })
        ).status,
      ).toBe(200);
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: security })).body
          .thread.resolved,
      ).toBe(true);
    });

    it("starts a topic thread in a channel with its first message", async () => {
      const created = await h.api("POST", "/threads", {
        cookie: security,
        body: {
          title: "Key rotation plan",
          channelId: secChannel.id,
          body: "Proposal inside.",
        },
      });
      expect(created.status).toBe(201);
      expect(created.body.thread).toMatchObject({
        kind: "topic",
        title: "Key rotation plan",
        entityId: null,
      });
      expect(created.body.messages[0].body).toBe("Proposal inside.");
      expect(
        (
          await h.api("POST", "/threads", {
            cookie: watcher,
            body: { title: "x", channelId: secChannel.id, body: "y" },
          })
        ).status,
      ).toBe(403);
    });

    it("requires a reason, an owner and a next action to escalate", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      const ownerId = await idOf(admin);
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/escalate`, {
            cookie: security,
            body: { reason: "Blocked", ownerUserId: ownerId },
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await h.api("POST", `/threads/${thread.id}/escalate`, {
            cookie: watcher,
            body: {
              reason: "Blocked",
              ownerUserId: ownerId,
              nextAction: "Decide",
            },
          })
        ).status,
      ).toBe(403);
      const ok = await h.api("POST", `/threads/${thread.id}/escalate`, {
        cookie: security,
        body: {
          reason: "Blocked on legal review",
          ownerUserId: ownerId,
          nextAction: "Get sign-off by Friday",
        },
      });
      expect(ok.status).toBe(200);
      expect(
        (await h.pool.query("select owner_label, next_action from escalations"))
          .rows[0],
      ).toEqual({ owner_label: "Boss", next_action: "Get sign-off by Friday" });
    });

    it("explains why an action is unavailable instead of failing silently", async () => {
      const thread = (
        await h.api("POST", "/threads", {
          cookie: security,
          body: { entityId: prId },
        })
      ).body.thread;
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: security })).body
          .actions,
      ).toMatchObject({ requestReview: "ok", assign: "ok", escalate: "ok" });
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: watcher })).body
          .actions,
      ).toMatchObject({
        requestReview: "no_permission",
        assign: "no_permission",
        escalate: "no_permission",
      });
      await h.pool.query("update connections set write_token_enc = null");
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: security })).body
          .actions.requestReview,
      ).toBe("no_write_token");
      const blocked = await h.api(
        "POST",
        `/entities/${prId}/actions/request-review`,
        { cookie: security, body: { login: "someone" } },
      );
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe("capability_unavailable");
      await h.pool.query(
        `update connections set write_token_enc = token_enc, capabilities = jsonb_set(capabilities, '{supportsReviewRequestsApi}', 'false')`,
      );
      expect(
        (await h.api("GET", `/threads/${thread.id}`, { cookie: security })).body
          .actions.requestReview,
      ).toBe("unsupported");
      expect(
        (
          await h.api("POST", `/entities/${prId}/actions/request-review`, {
            cookie: quality,
            body: { login: "x" },
          })
        ).status,
      ).toBe(404);
    });

    it("offers a names-only directory for pickers", async () => {
      const all = await h.api("GET", "/people", { cookie: security });
      expect(
        all.body.people.map((p: { displayName: string }) => p.displayName),
      ).toEqual(expect.arrayContaining(["Boss", "Sam", "Quinn"]));
      expect(JSON.stringify(all.body)).not.toContain("@example.com");
      expect(
        (await h.api("GET", "/people?q=qui", { cookie: security })).body.people,
      ).toHaveLength(1);
      expect((await h.api("GET", "/people")).status).toBe(401);
    });

    it("shows thread counts on the pull request list and keeps the audit trail intact", async () => {
      const list = await h.api("GET", `/pull-requests?division=${securityId}`, {
        cookie: security,
      });
      expect(list.body.items[0].thread).toMatchObject({
        messageCount: expect.any(Number),
      });
      expect(list.body.items[0].thread.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(await verifyAuditChain(h.pool)).toBeNull();
    });
  },
);
