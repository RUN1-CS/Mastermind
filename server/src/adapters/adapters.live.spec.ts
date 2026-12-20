import { describe, expect, it } from "vitest";
import { createGiteaAdapter } from "./gitea.ts";
import { createGithubAdapter } from "./github.ts";
import { latestReviewStates } from "./reviews.ts";

// Live checks against a real server. They run only when pointed at one:
//   TEST_GITEA_URL=http://127.0.0.1:3300 TEST_GITEA_TOKEN=... (a Gitea with org "acme", repo "platform": see docs/development)
//   TEST_GITHUB_PUBLIC=1 (unauthenticated calls to the public GitHub API; limited to 60 requests per hour)
const giteaUrl = process.env["TEST_GITEA_URL"];
const giteaToken = process.env["TEST_GITEA_TOKEN"];

describe.skipIf(!giteaUrl || !giteaToken)("Gitea (live)", () => {
  const adapter = () =>
    createGiteaAdapter({ baseUrl: giteaUrl!, token: giteaToken! });
  const repo = { owner: "acme", name: "platform" };

  it("probes the real server and reports honest capabilities", async () => {
    const probe = await adapter().probe();
    expect(probe.identity).toBe("admin");
    expect(probe.serverVersion).toMatch(/^\d+\.\d+/);
    expect(probe.capabilities.supportsReviewRequestsApi).toBe(true);
    expect(probe.capabilities).toMatchObject({
      supportsNativeSecurityAlerts: false,
      supportsWorkflowCheckRuns: false,
      supportsGraphqlSearch: false,
    });
  });

  it("discovers the repositories the token can see, including private ones", async () => {
    const repos = await adapter().listRepositories([]);
    expect(repos.map((r) => `${r.owner}/${r.name}:${r.visibility}`)).toEqual(
      expect.arrayContaining([
        "acme/platform:public",
        "acme/secret-infra:private",
      ]),
    );
    const scoped = await adapter().listRepositories(["acme"]);
    expect(scoped.every((r) => r.owner === "acme")).toBe(true);
  });

  it("reads pull requests, their diff size, reviews and checks", async () => {
    const a = adapter();
    const pulls = await a.listPullRequests(repo, {
      state: "all",
      updatedSince: null,
    });
    const pr = pulls.find((p) => p.number === 1)!;
    expect(pr).toMatchObject({
      title: "Add feature A",
      state: "open",
      draft: false,
      labels: ["security"],
      milestone: "v1.0",
    });
    expect(await a.getPullStats(repo, 1)).toEqual({
      additions: 1,
      deletions: 0,
      changedFiles: 1,
    });
    const reviews = await a.listReviews(repo, 1);
    expect(latestReviewStates(reviews, pr.requestedReviewers)[0]).toMatchObject(
      { state: "commented" },
    );
    const checks = await a.getChecks(repo, pr.headSha);
    expect(checks).toMatchObject({
      total: 2,
      passing: 1,
      failing: 1,
      pending: 0,
      source: "commit_status",
    });
  });

  it("lists issues without pull requests, and honours the since filter", async () => {
    const a = adapter();
    const all = await a.listIssues(repo, { state: "all", updatedSince: null });
    expect(all.map((i) => i.number).sort()).toEqual([2, 3, 4]);
    expect(all[0]).toMatchObject({ labels: ["bug"], state: "open" });
    expect(
      await a.listIssues(repo, {
        state: "all",
        updatedSince: new Date("2099-01-01T00:00:00Z"),
      }),
    ).toEqual([]);
  });

  it("reports a rejected token as an auth failure", async () => {
    const bad = createGiteaAdapter({
      baseUrl: giteaUrl!,
      token: "not-a-token",
    });
    await expect(bad.probe()).rejects.toMatchObject({
      name: "ProviderAuthError",
    });
  });
});

describe.skipIf(!process.env["TEST_GITHUB_PUBLIC"])(
  "GitHub public API (live, unauthenticated)",
  () => {
    const a = createGithubAdapter({
      baseUrl: "https://github.com",
      token: null,
    });
    const repo = { owner: "octocat", name: "Hello-World" };

    it("reads pull requests and issues of a public repository, without mixing the two", async () => {
      const pulls = await a.listPullRequests(repo, {
        state: "open",
        updatedSince: null,
      });
      expect(pulls.length).toBeGreaterThan(0);
      expect(pulls[0]).toMatchObject({ state: "open" });
      expect(pulls[0]!.headSha).toMatch(/^[0-9a-f]{40}$/);
      const issues = await a.listIssues(repo, {
        state: "open",
        updatedSince: null,
      });
      const pullNumbers = new Set(pulls.map((p) => p.number));
      expect(issues.every((i) => !pullNumbers.has(i.number))).toBe(true);
      expect(a.rateLimitRemaining()).not.toBeNull();
    });

    it("reads diff stats, reviews and checks for a pull request", async () => {
      const pulls = await a.listPullRequests(repo, {
        state: "open",
        updatedSince: null,
      });
      const first = pulls[0]!;
      const stats = await a.getPullStats(repo, first.number);
      expect(stats.changedFiles).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(await a.listReviews(repo, first.number))).toBe(true);
      const checks = await a.getChecks(repo, first.headSha);
      expect(checks.total).toBeGreaterThanOrEqual(0);
    });
  },
);
