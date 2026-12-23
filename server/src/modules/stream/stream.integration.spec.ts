import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StreamEventSchema, type StreamEvent } from "@mastermind/contracts";
import { createHarness, TEST_DATABASE_URL } from "../../test/harness.ts";

/** Reads a server-sent event stream and collects parsed events. */
function collect(response: Response) {
  const events: StreamEvent[] = [];
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        for (const block of buffer.split("\n\n").slice(0, -1)) {
          const data = block
            .split("\n")
            .find((line) => line.startsWith("data: "));
          if (data)
            events.push(StreamEventSchema.parse(JSON.parse(data.slice(6))));
        }
        buffer = buffer.slice(buffer.lastIndexOf("\n\n") + 2);
      }
    } catch {
      /* aborted */
    }
  })();
  const waitFor = async (predicate: (e: StreamEvent) => boolean, ms = 4000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = events.find(predicate);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 25));
    }
    return undefined;
  };
  return { events, waitFor };
}

describe.skipIf(!TEST_DATABASE_URL)("live updates stream", () => {
  let h: Awaited<ReturnType<typeof createHarness>>;
  let admin: string;
  let nobody: string;
  let securityId: string;
  const aborts: AbortController[] = [];
  const open = async (cookie: string) => {
    const controller = new AbortController();
    aborts.push(controller);
    const response = await h.app.request("/api/v1/stream", {
      headers: { cookie },
      signal: controller.signal,
    });
    return { response, ...collect(response) };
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
    nobody = (
      await h.signIn({
        sub: "nina",
        email: "nina@example.com",
        email_verified: true,
        name: "Nina",
      })
    ).cookie;
    securityId = (
      (await h.api("GET", "/workspace", { cookie: admin })).body
        .divisions as Array<{ id: string; key: string }>
    ).find((d) => d.key === "security")!.id;
    const access = (await h.api("GET", "/admin/access", { cookie: admin }))
      .body;
    const nina = access.users.find(
      (u: { email: string }) => u.email === "nina@example.com",
    );
    const memberAssignment = access.assignments.find(
      (a: { subjectId: string }) => a.subjectId === nina.id,
    );
    await h.api("DELETE", `/admin/assignments/${memberAssignment.id}`, {
      cookie: admin,
    }); // Nina can see no division at all
  });
  afterAll(async () => {
    for (const a of aborts) a.abort();
    await h.close();
  });

  it("requires a signed-in session", async () => {
    expect((await h.app.request("/api/v1/stream")).status).toBe(401);
  });

  it("greets the client, then delivers only what that person may see", async () => {
    const boss = await open(admin);
    const nina = await open(nobody);
    expect(boss.response.headers.get("content-type")).toMatch(
      /text\/event-stream/,
    );
    expect(await boss.waitFor((e) => e.type === "hello")).toBeDefined();

    await h.services.publish({
      type: "entity.updated",
      repoId: "gitea:x:repo",
      divisionIds: [securityId],
      pulls: 2,
      issues: 0,
    });
    expect(
      await boss.waitFor((e) => e.type === "entity.updated"),
    ).toMatchObject({ repoId: "gitea:x:repo", pulls: 2 });
    await new Promise((r) => setTimeout(r, 400));
    expect(nina.events.some((e) => e.type === "entity.updated")).toBe(false);
  });

  it("tells every open screen when configuration changes", async () => {
    const boss = await open(admin);
    const nina = await open(nobody);
    await h.api("POST", "/admin/divisions", {
      cookie: admin,
      body: {
        slug: "data",
        name: { en: "Data", ja: "データ" },
        description: { en: "", ja: "" },
        accent: "#12a594",
        icon: "database",
      },
    });
    expect(
      await boss.waitFor((e) => e.type === "config.changed"),
    ).toMatchObject({ scope: "division" });
    expect(
      await nina.waitFor((e) => e.type === "config.changed"),
    ).toMatchObject({ scope: "division" });
  });

  it("sends integration health only to people who manage integrations", async () => {
    const boss = await open(admin);
    const nina = await open(nobody);
    await h.services.publish({ type: "sync.health", connectionId: "abc" });
    expect(await boss.waitFor((e) => e.type === "sync.health")).toBeDefined();
    await new Promise((r) => setTimeout(r, 300));
    expect(nina.events.some((e) => e.type === "sync.health")).toBe(false);
  });
});
