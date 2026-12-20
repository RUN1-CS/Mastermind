import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChain } from "../../db/audit.ts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";

describe.skipIf(!TEST_DATABASE_URL)("sign-in, sessions and access", () => {
  let h: Awaited<ReturnType<typeof createHarness>>;
  beforeAll(async () => {
    h = await createHarness({ bootstrapAdmin: "boss@example.com" });
  });
  afterAll(async () => {
    await h.close();
  });

  it("rejects anonymous requests", async () => {
    expect((await h.api("GET", "/me")).status).toBe(401);
    expect((await h.api("GET", "/workspace")).status).toBe(401);
  });

  it("lists enabled providers publicly, without secrets", async () => {
    const { status, body } = await h.api("GET", "/auth/providers");
    expect(status).toBe(200);
    expect(body.providers).toEqual([{ id: "mock", name: "Mock IdP" }]);
  });

  it("signs the bootstrap admin in through the full OIDC flow and grants Org Admin", async () => {
    const { cookie, location } = await h.signIn(
      {
        sub: "boss",
        email: "boss@example.com",
        email_verified: true,
        name: "The Boss",
      },
      "/en/overview",
    );
    expect(location).toBe("/en/overview");
    expect(cookie).toMatch(/^mm_session=/);
    const me = await h.api("GET", "/me", { cookie });
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("boss@example.com");
    expect(
      me.body.grants.map((g: { permission: string }) => g.permission),
    ).toContain("access.manage");
  });

  it("gives an ordinary first-time user the default Member role only", async () => {
    const { cookie } = await h.signIn({
      sub: "alice",
      email: "alice@example.com",
      email_verified: true,
      name: "Alice",
      locale: "ja-JP",
    });
    const me = await h.api("GET", "/me", { cookie });
    const permissions = me.body.grants.map(
      (g: { permission: string }) => g.permission,
    );
    expect(permissions).toContain("division.view");
    expect(permissions).not.toContain("access.manage");
    expect(me.body.user.locale).toBe("ja");
    const denied = await h.api("GET", "/admin/access", { cookie });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("forbidden");
  });

  it("never redirects to another site after sign-in", async () => {
    for (const evil of [
      "//evil.example.com",
      "https://evil.example.com",
      "/\\evil.example.com",
    ]) {
      const { location } = await h.signIn(
        {
          sub: "alice",
          email: "alice@example.com",
          email_verified: true,
          name: "Alice",
        },
        evil,
      );
      expect(location).toBe("/");
    }
  });

  it("refuses a replayed or forged callback", async () => {
    h.idp.setClaims({
      sub: "alice",
      email: "alice@example.com",
      name: "Alice",
    });
    const login = await h.app.request("/api/v1/auth/oidc/mock/login");
    const authorize = await fetch(login.headers.get("location")!, {
      redirect: "manual",
    });
    const callback = new URL(authorize.headers.get("location")!);
    const first = await h.app.request(callback.pathname + callback.search);
    expect(first.headers.get("location")).toBe("/");
    const replay = await h.app.request(callback.pathname + callback.search);
    expect(replay.headers.get("location")).toBe("/login?error=signin_failed");
    expect(replay.headers.get("set-cookie")).toBeNull();
    const forged = await h.app.request(
      "/api/v1/auth/oidc/mock/callback?code=x&state=nope",
    );
    expect(forged.headers.get("location")).toBe("/login?error=signin_failed");
  });

  it("requires the CSRF header and a same-origin Origin on unsafe requests", async () => {
    const { cookie } = await h.signIn({
      sub: "alice",
      email: "alice@example.com",
      email_verified: true,
      name: "Alice",
    });
    const noHeader = await h.app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: { cookie },
    });
    expect(noHeader.status).toBe(403);
    const crossSite = await h.app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: {
        cookie,
        "x-requested-with": "mastermind",
        origin: "https://evil.example.com",
      },
    });
    expect(crossSite.status).toBe(403);
    expect((await h.api("GET", "/me", { cookie })).status).toBe(200);
  });

  it("ends the session on sign-out", async () => {
    const { cookie } = await h.signIn({
      sub: "alice",
      email: "alice@example.com",
      email_verified: true,
      name: "Alice",
    });
    expect((await h.api("POST", "/auth/logout", { cookie })).status).toBe(200);
    expect((await h.api("GET", "/me", { cookie })).status).toBe(401);
  });

  it("stops a disabled account immediately, and protects the last Org Admin", async () => {
    const admin = await h.signIn({
      sub: "boss",
      email: "boss@example.com",
      email_verified: true,
      name: "The Boss",
    });
    const victim = await h.signIn({
      sub: "carol",
      email: "carol@example.com",
      email_verified: true,
      name: "Carol",
    });
    const access = await h.api("GET", "/admin/access", {
      cookie: admin.cookie,
    });
    const carol = access.body.users.find(
      (u: { email: string }) => u.email === "carol@example.com",
    );
    const boss = access.body.users.find(
      (u: { email: string }) => u.email === "boss@example.com",
    );
    expect(
      (
        await h.api("PATCH", `/admin/users/${carol.id}`, {
          cookie: admin.cookie,
          body: { disabled: true },
        })
      ).status,
    ).toBe(200);
    expect((await h.api("GET", "/me", { cookie: victim.cookie })).status).toBe(
      401,
    );
    const blocked = await h.signIn({
      sub: "carol",
      email: "carol@example.com",
      email_verified: true,
      name: "Carol",
    });
    expect(blocked.location).toBe("/login?error=account_disabled");
    const self = await h.api("PATCH", `/admin/users/${boss.id}`, {
      cookie: admin.cookie,
      body: { disabled: true },
    });
    expect(self.status).toBe(409);
    const adminRole = access.body.roles.find(
      (r: { key: string }) => r.key === "org_admin",
    );
    const adminAssignment = access.body.assignments.find(
      (a: { subjectId: string; roleId: string }) =>
        a.subjectId === boss.id && a.roleId === adminRole.id,
    );
    const removal = await h.api(
      "DELETE",
      `/admin/assignments/${adminAssignment.id}`,
      { cookie: admin.cookie },
    );
    expect(removal.status).toBe(409);
    expect(removal.body.error.message).toMatch(/last Org Admin/);
  });

  it("keeps the audit trail intact and free of secrets", async () => {
    const admin = await h.signIn({
      sub: "boss",
      email: "boss@example.com",
      email_verified: true,
      name: "The Boss",
    });
    await h.api("PUT", "/admin/oidc-providers/second", {
      cookie: admin.cookie,
      body: {
        id: "second",
        name: "Second",
        issuer: "https://idp.example.com",
        clientId: "x",
        clientSecret: "super-secret-value",
      },
    });
    const { rows } = await h.pool.query(
      "select count(*)::int as n from audit_log where after::text like '%super-secret-value%'",
    );
    expect(rows[0].n).toBe(0);
    const broken = await verifyAuditChain(h.pool);
    expect(broken).toBeNull();
    const recent = await h.api("GET", "/admin/audit", { cookie: admin.cookie });
    expect(Number(recent.body.entries[0].id)).toBeGreaterThan(
      Number(recent.body.entries[1].id),
    ); // newest first, in numeric order
    const list = await h.api("GET", "/admin/oidc-providers", {
      cookie: admin.cookie,
    });
    expect(JSON.stringify(list.body)).not.toContain("super-secret-value");
    expect(
      list.body.providers.find((p: { id: string }) => p.id === "second")
        .hasSecret,
    ).toBe(true);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("provider rules", () => {
  it("merges accounts by verified email when the provider opts in", async () => {
    const h = await createHarness({ linkByEmail: true });
    try {
      await h.signIn({
        sub: "first",
        email: "same@example.com",
        email_verified: true,
        name: "First",
      });
      const second = await h.signIn({
        sub: "second",
        email: "same@example.com",
        email_verified: true,
        name: "Second",
      });
      expect(second.location).toBe("/");
      const { rows } = await h.pool.query(
        "select count(*)::int as n from users",
      );
      expect(rows[0].n).toBe(1);
      const unverified = await h.signIn({
        sub: "third",
        email: "same@example.com",
        email_verified: false,
        name: "Third",
      });
      expect(unverified.location).toBe("/login?error=email_in_use");
    } finally {
      await h.close();
    }
  });

  it("rejects email domains that are not allowed", async () => {
    const h = await createHarness({ allowedDomains: ["example.com"] });
    try {
      const ok = await h.signIn({
        sub: "a",
        email: "a@example.com",
        email_verified: true,
        name: "A",
      });
      expect(ok.location).toBe("/");
      const no = await h.signIn({
        sub: "b",
        email: "b@other.org",
        email_verified: true,
        name: "B",
      });
      expect(no.location).toBe("/login?error=domain_not_allowed");
      expect(no.cookie).toBe("");
    } finally {
      await h.close();
    }
  });

  it("does not merge accounts by email unless the provider opts in", async () => {
    const h = await createHarness();
    try {
      await h.signIn({
        sub: "first",
        email: "same@example.com",
        email_verified: true,
        name: "First",
      });
      const second = await h.signIn({
        sub: "second",
        email: "same@example.com",
        email_verified: true,
        name: "Second",
      });
      expect(second.location).toBe("/login?error=email_in_use");
      const { rows } = await h.pool.query(
        "select count(*)::int as n from users",
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await h.close();
    }
  });
});

describe.skipIf(!TEST_DATABASE_URL)("identity provider over plain http", () => {
  it("is refused in production by default, with a clear hint for the operator", async () => {
    const h = await createHarness({ nodeEnv: "production" });
    try {
      const login = await h.app.request("/api/v1/auth/oidc/mock/login");
      expect(login.status).toBe(302);
      expect(login.headers.get("location")).toBe(
        "/login?error=provider_unavailable",
      );
      const admin = await h
        .signIn({ sub: "x", email: "x@example.com" })
        .catch(() => null);
      expect(admin?.cookie ?? "").toBe("");
    } finally {
      await h.close();
    }
  });

  it("works in production once the operator explicitly opts in", async () => {
    const h = await createHarness({
      nodeEnv: "production",
      allowInsecureOidc: true,
    });
    try {
      const result = await h.signIn({
        sub: "x",
        email: "x@example.com",
        email_verified: true,
        name: "X",
      });
      expect(result.location).toBe("/");
      expect(result.cookie).toMatch(/^mm_session=/);
    } finally {
      await h.close();
    }
  });
});
