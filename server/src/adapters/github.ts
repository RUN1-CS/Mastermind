import { ApiClient } from "./http.ts";
import type {
  GitProviderAdapter,
  ProbeResult,
  RemoteChecks,
  RemoteIssue,
  RemotePerson,
  RemotePull,
  RemoteRepo,
  RemoteReview,
  RepoRef,
} from "./types.ts";
import type { ReviewState } from "@mastermind/contracts";

interface GUser {
  login: string;
  name?: string | null;
  avatar_url?: string;
}
interface GPull {
  number: number;
  title: string;
  body: string | null;
  user: GUser | null;
  state: "open" | "closed";
  draft?: boolean;
  merged_at: string | null;
  labels: Array<{ name: string }>;
  milestone: { title: string } | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  head: { sha: string };
  requested_reviewers?: GUser[];
}
interface GIssue {
  number: number;
  title: string;
  body: string | null;
  user: GUser | null;
  assignees?: GUser[];
  state: "open" | "closed";
  labels: Array<{ name: string } | string>;
  milestone: { title: string } | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  pull_request?: unknown;
}

const ghost: RemotePerson = {
  login: "ghost",
  displayName: null,
  avatarUrl: null,
};
const person = (u: GUser | null | undefined): RemotePerson =>
  u
    ? {
        login: u.login,
        displayName: u.name || null,
        avatarUrl: u.avatar_url || null,
      }
    : ghost;
const labelName = (l: { name: string } | string) =>
  typeof l === "string" ? l : l.name;
const REVIEW_STATES: Record<string, ReviewState> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  COMMENTED: "commented",
  DISMISSED: "dismissed",
  PENDING: "pending",
};

/** github.com uses api.github.com; GitHub Enterprise Server serves its API under /api/v3. */
export function githubApiBase(baseUrl: string): string {
  const url = new URL(baseUrl);
  return url.hostname === "github.com" || url.hostname === "api.github.com"
    ? "https://api.github.com"
    : `${url.origin}/api/v3`;
}

export function createGithubAdapter(options: {
  baseUrl: string;
  token: string | null;
  fetchImpl?: typeof fetch;
}): GitProviderAdapter {
  const client = new ApiClient({
    baseUrl: githubApiBase(options.baseUrl),
    token: options.token,
    authScheme: "Bearer",
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
  const repoPath = (r: RepoRef) =>
    `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;

  return {
    kind: "github",

    async probe(): Promise<ProbeResult> {
      const me = await client.get<GUser>("/user");
      const enterpriseVersion = me.headers.get("x-github-enterprise-version");
      return {
        identity: me.data.login,
        serverVersion: enterpriseVersion,
        // GitHub offers all four. Whether this token may use them depends on its permissions, which only a real call shows.
        capabilities: {
          supportsNativeSecurityAlerts: true,
          supportsWorkflowCheckRuns: true,
          supportsGraphqlSearch: true,
          supportsReviewRequestsApi: true,
        },
        notes: [
          "Security alert access depends on the token's permissions and is checked when alerts are first synced.",
        ],
      };
    },

    async listRepositories(orgs) {
      const out: RemoteRepo[] = [];
      type R = {
        id: number;
        name: string;
        owner: GUser;
        default_branch: string;
        private: boolean;
        visibility?: string;
        archived: boolean;
        html_url: string;
      };
      const take = (items: R[]) => {
        for (const r of items)
          out.push({
            externalId: String(r.id),
            owner: r.owner.login,
            name: r.name,
            defaultBranch: r.default_branch || "main",
            archived: r.archived,
            url: r.html_url,
            visibility:
              r.visibility === "internal"
                ? "internal"
                : r.private
                  ? "private"
                  : "public",
          });
      };
      if (orgs.length)
        for (const org of orgs)
          await client.paginate<R>(
            `/orgs/${encodeURIComponent(org)}/repos`,
            { type: "all", per_page: 100 },
            take,
          );
      else
        await client.paginate<R>(
          "/user/repos",
          {
            affiliation: "owner,collaborator,organization_member",
            per_page: 100,
          },
          take,
        );
      return out;
    },

    async listPullRequests(repo, { state, updatedSince }) {
      const out: RemotePull[] = [];
      await client.paginate<GPull>(
        `${repoPath(repo)}/pulls`,
        { state, sort: "updated", direction: "desc", per_page: 100 },
        (items) => {
          for (const p of items) {
            if (updatedSince && new Date(p.updated_at) < updatedSince)
              return false;
            out.push({
              number: p.number,
              title: p.title,
              body: p.body ?? "",
              author: person(p.user),
              state: p.state,
              draft: p.draft ?? false,
              merged: p.merged_at !== null,
              labels: p.labels.map((l) => l.name),
              milestone: p.milestone?.title ?? null,
              createdAt: p.created_at,
              updatedAt: p.updated_at,
              mergedAt: p.merged_at,
              closedAt: p.closed_at,
              url: p.html_url,
              headSha: p.head.sha,
              requestedReviewers: (p.requested_reviewers ?? []).map(person),
            });
          }
        },
      );
      return out;
    },

    async getPullStats(repo, number) {
      const { data } = await client.get<{
        additions: number;
        deletions: number;
        changed_files: number;
      }>(`${repoPath(repo)}/pulls/${number}`);
      return {
        additions: data.additions ?? 0,
        deletions: data.deletions ?? 0,
        changedFiles: data.changed_files ?? 0,
      };
    },

    async listReviews(repo, number) {
      const out: RemoteReview[] = [];
      await client.paginate<{
        user: GUser | null;
        state: string;
        submitted_at?: string;
      }>(
        `${repoPath(repo)}/pulls/${number}/reviews`,
        { per_page: 100 },
        (items) => {
          for (const r of items)
            if (r.user)
              out.push({
                person: person(r.user),
                state: REVIEW_STATES[r.state] ?? "pending",
                submittedAt: r.submitted_at ?? "",
              });
        },
      );
      return out;
    },

    async getChecks(repo, headSha): Promise<RemoteChecks> {
      const runs = (
        await client.get<{
          check_runs: Array<{ status: string; conclusion: string | null }>;
        }>(`${repoPath(repo)}/commits/${headSha}/check-runs`, { per_page: 100 })
      ).data.check_runs;
      const statuses = (
        await client.get<{ statuses: Array<{ state: string }> }>(
          `${repoPath(repo)}/commits/${headSha}/status`,
        )
      ).data.statuses;
      const bad = new Set([
        "failure",
        "cancelled",
        "timed_out",
        "action_required",
        "stale",
        "startup_failure",
      ]);
      let failing = runs.filter(
        (r) =>
          r.status === "completed" &&
          r.conclusion !== null &&
          bad.has(r.conclusion),
      ).length;
      let pending = runs.filter((r) => r.status !== "completed").length;
      failing += statuses.filter(
        (s) => s.state === "failure" || s.state === "error",
      ).length;
      pending += statuses.filter((s) => s.state === "pending").length;
      const total = runs.length + statuses.length;
      return {
        total,
        passing: total - failing - pending,
        failing,
        pending,
        source: runs.length > 0 ? "check_run" : "commit_status",
      };
    },

    async listIssues(repo, { state, updatedSince }) {
      const out: RemoteIssue[] = [];
      await client.paginate<GIssue>(
        `${repoPath(repo)}/issues`,
        {
          state,
          sort: "updated",
          direction: "desc",
          per_page: 100,
          ...(updatedSince ? { since: updatedSince.toISOString() } : {}),
        },
        (items) => {
          for (const i of items) {
            if (i.pull_request) continue; // GitHub returns pull requests in the issues list
            out.push({
              number: i.number,
              title: i.title,
              body: i.body ?? "",
              author: person(i.user),
              assignees: (i.assignees ?? []).map(person),
              state: i.state,
              labels: i.labels.map(labelName),
              milestone: i.milestone?.title ?? null,
              createdAt: i.created_at,
              updatedAt: i.updated_at,
              closedAt: i.closed_at,
              url: i.html_url,
            });
          }
        },
      );
      return out;
    },

    async requestReview(repo, number, logins) {
      await client.send(
        "POST",
        `${repoPath(repo)}/pulls/${number}/requested_reviewers`,
        { reviewers: logins },
      );
    },

    async assign(repo, number, logins) {
      await client.send(
        "POST",
        `${repoPath(repo)}/issues/${number}/assignees`,
        { assignees: logins },
      );
    },

    rateLimitRemaining: () => client.remaining,
  };
}
