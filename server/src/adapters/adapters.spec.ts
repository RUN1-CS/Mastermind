import { describe, expect, it } from "vitest";
import {
  ApiClient,
  NotFoundError,
  ProviderAuthError,
  RateLimitError,
  TransientError,
} from "./http.ts";
import { createGiteaAdapter } from "./gitea.ts";
import { createGithubAdapter, githubApiBase } from "./github.ts";
import { latestReviewStates } from "./reviews.ts";
import type { RemotePerson, RemoteReview } from "./types.ts";

const reply = (body: unknown, init: ResponseInit = {}) =>
  Response.json(body, init);
const client = (fetchImpl: typeof fetch) =>
  new ApiClient({
    baseUrl: "https://git.example.com/api/v1",
    token: "T",
    authScheme: "token",
    fetchImpl,
  });

describe("ApiClient", () => {
  it("sends the token and reads the remaining rate limit", async () => {
    let seen: Headers | undefined;
    const api = client(async (_url, init) => {
      seen = new Headers(init?.headers);
      return reply(
        { ok: true },
        { headers: { "x-ratelimit-remaining": "4999" } },
      );
    });
    await api.get("/user");
    expect(seen?.get("authorization")).toBe("token T");
    expect(api.remaining).toBe(4999);
  });

  it("turns an exhausted limit into a RateLimitError that says when to retry", async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const api = client(async () =>
      reply(
        { message: "limit" },
        {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(reset),
          },
        },
      ),
    );
    const error = await api.get("/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).resetAt.getTime()).toBe(reset * 1000);
  });

  it("honours Retry-After on 429", async () => {
    const api = client(async () =>
      reply({}, { status: 429, headers: { "retry-after": "30" } }),
    );
    const error = (await api
      .get("/x")
      .catch((e: unknown) => e)) as RateLimitError;
    expect(error.resetAt.getTime() - Date.now()).toBeGreaterThan(25_000);
  });

  it("separates bad tokens, missing things and server trouble", async () => {
    expect(
      await client(async () => reply({}, { status: 401 }))
        .get("/x")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(ProviderAuthError);
    expect(
      await client(async () => reply({}, { status: 403 }))
        .get("/x")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(ProviderAuthError);
    expect(
      await client(async () => reply({}, { status: 404 }))
        .get("/x")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(NotFoundError);
    expect(
      await client(async () => reply({}, { status: 502 }))
        .get("/x")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(TransientError);
    expect(
      await client(async () => {
        throw new TypeError("fetch failed");
      })
        .get("/x")
        .catch((e: unknown) => e),
    ).toBeInstanceOf(TransientError);
  });

  it("follows next links and stops when asked", async () => {
    const pages: Record<string, unknown[]> = {
      "1": [1, 2],
      "2": [3, 4],
      "3": [5],
    };
    const api = client(async (url) => {
      const page = new URL(String(url)).searchParams.get("page") ?? "1";
      const next =
        Number(page) < 3
          ? `<https://git.example.com/api/v1/items?page=${Number(page) + 1}>; rel="next"`
          : "";
      return reply(pages[page], { headers: next ? { link: next } : {} });
    });
    const all: number[] = [];
    await api.paginate<number>("/items", {}, (items) => {
      all.push(...items);
    });
    expect(all).toEqual([1, 2, 3, 4, 5]);
    const some: number[] = [];
    await api.paginate<number>("/items", {}, (items) => {
      some.push(...items);
      return false;
    });
    expect(some).toEqual([1, 2]);
  });

  it("never follows a pagination link to another host (the token would leak)", async () => {
    const api = client(async () =>
      reply([1], {
        headers: {
          link: '<https://evil.example.net/steal?page=2>; rel="next"',
        },
      }),
    );
    await expect(api.paginate<number>("/items", {}, () => {})).rejects.toThrow(
      /another origin/,
    );
  });
});

describe("review states", () => {
  const alice: RemotePerson = {
    login: "alice",
    displayName: null,
    avatarUrl: null,
  };
  const bob: RemotePerson = {
    login: "bob",
    displayName: null,
    avatarUrl: null,
  };
  const review = (
    person: RemotePerson,
    state: RemoteReview["state"],
    at: string,
  ): RemoteReview => ({ person, state, submittedAt: at });

  it("uses each reviewer's latest decision, and a comment does not hide an approval", () => {
    const result = latestReviewStates(
      [
        review(alice, "changes_requested", "2026-01-01"),
        review(alice, "approved", "2026-01-02"),
        review(alice, "commented", "2026-01-03"),
      ],
      [],
    );
    expect(result).toEqual([{ person: alice, state: "approved" }]);
  });

  it("shows requested reviewers who have not reviewed as pending", () => {
    const result = latestReviewStates(
      [review(alice, "approved", "2026-01-01")],
      [bob, alice],
    );
    expect(result.map((r) => [r.person.login, r.state])).toEqual([
      ["alice", "approved"],
      ["bob", "pending"],
    ]);
  });
});

describe("GitHub addressing", () => {
  it("uses api.github.com for github.com and /api/v3 for Enterprise Server", () => {
    expect(githubApiBase("https://github.com")).toBe("https://api.github.com");
    expect(githubApiBase("https://ghe.example.com/anything")).toBe(
      "https://ghe.example.com/api/v3",
    );
  });
});

describe("Gitea adapter (recorded shapes)", () => {
  it("maps the pull list, ignoring PRs older than the cursor", async () => {
    const pull = (n: number, at: string) => ({
      number: n,
      title: `PR ${n}`,
      body: "closes #1",
      user: { login: "admin", full_name: "" },
      state: "open",
      draft: false,
      merged: false,
      labels: [{ name: "security" }],
      milestone: { title: "v1.0" },
      created_at: at,
      updated_at: at,
      merged_at: null,
      closed_at: null,
      html_url: `https://git.example.com/a/b/pulls/${n}`,
      head: { sha: "abc" },
      requested_reviewers: null,
    });
    const adapter = createGiteaAdapter({
      baseUrl: "https://git.example.com",
      token: "T",
      fetchImpl: async () =>
        reply([
          pull(3, "2026-03-01T00:00:00Z"),
          pull(2, "2026-02-01T00:00:00Z"),
          pull(1, "2026-01-01T00:00:00Z"),
        ]),
    });
    const result = await adapter.listPullRequests(
      { owner: "a", name: "b" },
      { state: "all", updatedSince: new Date("2026-01-15T00:00:00Z") },
    );
    expect(result.map((p) => p.number)).toEqual([3, 2]);
    expect(result[0]).toMatchObject({
      labels: ["security"],
      milestone: "v1.0",
      requestedReviewers: [],
    });
  });
});

// These fixtures follow GitHub's documented response shapes. They were not recorded from a live server,
// so they guard the mapping logic but are not proof of parity with every GitHub version.
describe("GitHub adapter (documented shapes)", () => {
  const route =
    (table: Record<string, unknown>): typeof fetch =>
    async (input) => {
      const url = new URL(String(input));
      const hit = Object.entries(table).find(([path]) =>
        url.pathname.endsWith(path),
      );
      return hit
        ? reply(hit[1])
        : reply({ message: "Not Found" }, { status: 404 });
    };
  const user = {
    login: "octo",
    name: "Octo Cat",
    avatar_url: "https://avatars.example/octo",
  };

  it("maps pull requests, drafts and requested reviewers, and stops at the cursor", async () => {
    const pull = (n: number, at: string, extra: object = {}) => ({
      number: n,
      title: `PR ${n}`,
      body: null,
      user,
      state: "open",
      draft: false,
      merged_at: null,
      labels: [{ name: "infra" }],
      milestone: null,
      created_at: at,
      updated_at: at,
      closed_at: null,
      html_url: `https://github.com/o/r/pull/${n}`,
      head: { sha: "deadbeef" },
      requested_reviewers: [user],
      ...extra,
    });
    const adapter = createGithubAdapter({
      baseUrl: "https://github.com",
      token: "T",
      fetchImpl: route({
        "/repos/o/r/pulls": [
          pull(9, "2026-03-01T00:00:00Z", { draft: true }),
          pull(8, "2026-02-01T00:00:00Z", {
            merged_at: "2026-02-02T00:00:00Z",
            state: "closed",
          }),
          pull(7, "2025-01-01T00:00:00Z"),
        ],
      }),
    });
    const result = await adapter.listPullRequests(
      { owner: "o", name: "r" },
      { state: "all", updatedSince: new Date("2026-01-01T00:00:00Z") },
    );
    expect(result.map((p) => p.number)).toEqual([9, 8]);
    expect(result[0]).toMatchObject({
      draft: true,
      labels: ["infra"],
      body: "",
      requestedReviewers: [{ login: "octo", displayName: "Octo Cat" }],
    });
    expect(result[1]).toMatchObject({ merged: true, state: "closed" });
  });

  it("leaves pull requests out of the issue list", async () => {
    const issue = (n: number, extra: object = {}) => ({
      number: n,
      title: `I ${n}`,
      body: "b",
      user,
      assignees: [],
      state: "open",
      labels: ["bug", { name: "p1" }],
      milestone: { title: "v2" },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
      closed_at: null,
      html_url: "https://github.com/o/r/issues/1",
      ...extra,
    });
    const adapter = createGithubAdapter({
      baseUrl: "https://github.com",
      token: "T",
      fetchImpl: route({
        "/repos/o/r/issues": [
          issue(1),
          issue(2, { pull_request: { url: "x" } }),
        ],
      }),
    });
    const result = await adapter.listIssues(
      { owner: "o", name: "r" },
      { state: "all", updatedSince: null },
    );
    expect(result.map((i) => i.number)).toEqual([1]);
    expect(result[0]).toMatchObject({ labels: ["bug", "p1"], milestone: "v2" });
  });

  it("combines check runs and commit statuses, preferring check runs as the source", async () => {
    const adapter = createGithubAdapter({
      baseUrl: "https://github.com",
      token: "T",
      fetchImpl: route({
        "/commits/abc/check-runs": {
          check_runs: [
            { status: "completed", conclusion: "success" },
            { status: "completed", conclusion: "failure" },
            { status: "in_progress", conclusion: null },
            { status: "completed", conclusion: "skipped" },
          ],
        },
        "/commits/abc/status": {
          statuses: [{ state: "success" }, { state: "error" }],
        },
      }),
    });
    expect(await adapter.getChecks({ owner: "o", name: "r" }, "abc")).toEqual({
      total: 6,
      passing: 3,
      failing: 2,
      pending: 1,
      source: "check_run",
    });
  });

  it("reads the Enterprise version from the response headers during the probe", async () => {
    const adapter = createGithubAdapter({
      baseUrl: "https://ghe.example.com",
      token: "T",
      fetchImpl: async () =>
        reply(user, { headers: { "x-github-enterprise-version": "3.14.2" } }),
    });
    expect(await adapter.probe()).toMatchObject({
      identity: "octo",
      serverVersion: "3.14.2",
    });
  });
});
