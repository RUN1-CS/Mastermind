import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChain } from "../../db/audit.ts";
import { seedDefaults } from "../../db/seed.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";

describe.skipIf(!TEST_DATABASE_URL)(
  "divisions, channels and seeded defaults",
  () => {
    let h: Awaited<ReturnType<typeof createHarness>>;
    let admin: string;
    let member: string;
    type Div = {
      id: string;
      slug: string;
      key: string;
      isDefault: boolean;
      modified: boolean;
      archived: boolean;
      name: { en: string };
    };
    type Chan = {
      id: string;
      slug: string;
      kind: string;
      divisionId: string | null;
      isDefault: boolean;
      archived: boolean;
    };

    const workspace = async (cookie: string) =>
      (await h.api("GET", "/workspace", { cookie })).body as {
        divisions: Div[];
        channels: Chan[];
        slugRedirects: Record<string, string>;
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
      member = (
        await h.signIn({
          sub: "mia",
          email: "mia@example.com",
          email_verified: true,
          name: "Mia",
        })
      ).cookie;
    });
    afterAll(async () => {
      await h.close();
    });

    it("ships the five divisions and nineteen channels as editable defaults", async () => {
      const ws = await workspace(admin);
      expect(ws.divisions.filter((d) => d.isDefault).map((d) => d.key)).toEqual(
        ["architecture", "software", "security", "infrastructure", "quality"],
      );
      expect(ws.channels.filter((c) => c.isDefault)).toHaveLength(19);
      expect(ws.channels.filter((c) => c.kind === "system")).toHaveLength(3);
    });

    it("shows members the divisions but hides the admin channels", async () => {
      const ws = await workspace(member);
      expect(ws.divisions).toHaveLength(5);
      const slugs = ws.channels.map((c) => c.slug);
      expect(slugs).toContain("admin-announcements-en-ja");
      expect(slugs).not.toContain("admin-integrations-and-sync");
      expect(slugs).not.toContain("admin-access-and-audit");
      expect(ws.channels).toHaveLength(16);
    });

    it("seeding twice changes nothing, and never overwrites what an admin changed", async () => {
      const software = (await workspace(admin)).divisions.find(
        (d) => d.key === "software",
      )!;
      const renamed = await h.api("PATCH", `/admin/divisions/${software.id}`, {
        cookie: admin,
        body: {
          name: { en: "Product Engineering", ja: "プロダクトエンジニアリング" },
        },
      });
      expect(renamed.status).toBe(200);
      expect(renamed.body.modified).toBe(true);
      // Pretend a new release shipped newer defaults.
      await h.pool.query("update divisions set default_version = 0");
      await h.pool.query("update channels set default_version = 0");
      await seedDefaults(h.pool);
      await seedDefaults(h.pool);
      const after = (await workspace(admin)).divisions;
      expect(after).toHaveLength(5);
      expect(after.find((d) => d.key === "software")!.name.en).toBe(
        "Product Engineering",
      );
      expect(after.find((d) => d.key === "quality")!.name.en).toBe(
        "Quality Engineering",
      );
    });

    it("resets a shipped division to its default", async () => {
      const software = (await workspace(admin)).divisions.find(
        (d) => d.key === "software",
      )!;
      const reset = await h.api(
        "POST",
        `/admin/divisions/${software.id}/reset`,
        { cookie: admin },
      );
      expect(reset.status).toBe(200);
      expect(reset.body.name.en).toBe("Software Engineering");
      expect(reset.body.modified).toBe(false);
    });

    it("creates, renames (keeping the old link working), archives and deletes a custom division", async () => {
      const created = await h.api("POST", "/admin/divisions", {
        cookie: admin,
        body: {
          slug: "data",
          name: { en: "Data Engineering", ja: "データエンジニアリング" },
          description: { en: "", ja: "" },
          accent: "#12a594",
          icon: "database",
        },
      });
      expect(created.status).toBe(201);
      const id = created.body.id as string;
      const duplicate = await h.api("POST", "/admin/divisions", {
        cookie: admin,
        body: { ...created.body, slug: "data" },
      });
      expect(duplicate.status).toBe(409);
      expect(
        (
          await h.api("PATCH", `/admin/divisions/${id}`, {
            cookie: admin,
            body: { slug: "data-platform" },
          })
        ).status,
      ).toBe(200);
      expect((await workspace(admin)).slugRedirects["data"]).toBe(
        "data-platform",
      );
      expect(
        (await h.api("DELETE", `/admin/divisions/${id}`, { cookie: admin }))
          .status,
      ).toBe(409); // must archive first
      expect(
        (
          await h.api("POST", `/admin/divisions/${id}/archive`, {
            cookie: admin,
          })
        ).status,
      ).toBe(200);
      expect(
        (await workspace(member)).divisions.map((d) => d.id),
      ).not.toContain(id);
      expect(
        (await h.api("DELETE", `/admin/divisions/${id}`, { cookie: admin }))
          .status,
      ).toBe(200);
    });

    it("never deletes shipped items or system channels", async () => {
      const ws = await workspace(admin);
      const quality = ws.divisions.find((d) => d.key === "quality")!;
      await h.api("POST", `/admin/divisions/${quality.id}/archive`, {
        cookie: admin,
      });
      expect(
        (
          await h.api("DELETE", `/admin/divisions/${quality.id}`, {
            cookie: admin,
          })
        ).status,
      ).toBe(409);
      await h.api("POST", `/admin/divisions/${quality.id}/restore`, {
        cookie: admin,
      });
      const system = ws.channels.find((c) => c.kind === "system")!;
      expect(
        (
          await h.api("POST", `/admin/channels/${system.id}/archive`, {
            cookie: admin,
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await h.api("DELETE", `/admin/channels/${system.id}`, {
            cookie: admin,
          })
        ).status,
      ).toBe(409);
    });

    it("refuses admin changes from a Member", async () => {
      const ws = await workspace(member);
      expect(
        (await h.api("POST", "/admin/divisions", { cookie: member, body: {} }))
          .status,
      ).toBe(403);
      expect(
        (
          await h.api("PATCH", `/admin/channels/${ws.channels[0]!.id}`, {
            cookie: member,
            body: { slug: "x" },
          })
        ).status,
      ).toBe(403);
    });

    it("lets a Division Lead manage channels in their own division only", async () => {
      const ws = await workspace(admin);
      const security = ws.divisions.find((d) => d.key === "security")!;
      const quality = ws.divisions.find((d) => d.key === "quality")!;
      const access = (await h.api("GET", "/admin/access", { cookie: admin }))
        .body;
      const mia = access.users.find(
        (u: { email: string }) => u.email === "mia@example.com",
      );
      const lead = access.roles.find(
        (r: { key: string }) => r.key === "division_lead",
      );
      const grant = await h.api("POST", "/admin/assignments", {
        cookie: admin,
        body: {
          subjectType: "user",
          subjectId: mia.id,
          roleId: lead.id,
          scope: { type: "division", id: security.id },
        },
      });
      expect(grant.status).toBe(201);
      const body = (divisionId: string) => ({
        divisionId,
        slug: "war-room",
        name: { en: "war-room", ja: "作戦室" },
        charter: { en: "Incident coordination.", ja: "インシデントの調整。" },
        kind: "standard",
      });
      expect(
        (
          await h.api("POST", "/admin/channels", {
            cookie: member,
            body: body(security.id),
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await h.api("POST", "/admin/channels", {
            cookie: member,
            body: body(quality.id),
          })
        ).status,
      ).toBe(403);
      expect(
        (await h.api("POST", "/admin/divisions", { cookie: member, body: {} }))
          .status,
      ).toBe(403);
    });

    it("validates input and returns the standard error shape", async () => {
      const bad = await h.api("POST", "/admin/divisions", {
        cookie: admin,
        body: { slug: "Bad Slug", name: { en: "x" } },
      });
      expect(bad.status).toBe(422);
      expect(bad.body.error.code).toBe("validation_failed");
    });

    it("leaves a verifiable audit trail of every change", async () => {
      expect(await verifyAuditChain(h.pool)).toBeNull();
      const { rows } = await h.pool.query(
        "select count(*)::int as n from audit_log where action like 'division.%' or action like 'channel.%' or action like 'access.%'",
      );
      expect(rows[0].n).toBeGreaterThanOrEqual(8);
    });
  },
);
