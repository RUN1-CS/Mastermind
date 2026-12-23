import { NO_CAPABILITIES, type ReviewState } from "@mastermind/contracts";
import { ApiClient, NotFoundError } from "./http.ts";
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

interface GUser {
  login: string;
  full_name?: string;
  avatar_url?: string;
}
interface GLabel {
  name: string;
}
interface GPull {
  number: number;
  title: string;
  body: string | null;
  user: GUser;
  state: "open" | "closed";
  draft?: boolean;
  merged: boolean;
  labels: GLabel[] | null;
  milestone: { title: string } | null;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  closed_at: string | null;
  html_url: string;
  head: { sha: string };
  requested_reviewers: GUser[] | null;
}
interface GIssue {
  number: number;
  title: string;
  body: string | null;
  user: GUser;
  assignees: GUser[] | null;
  state: "open" | "closed";
  labels: GLabel[] | null;
  milestone: { title: string } | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  pull_request?: unknown;
}

const person = (u: GUser): RemotePerson => ({
  login: u.login,
  displayName: u.full_name || null,
  avatarUrl: u.avatar_url || null,
});

const REVIEW_STATES: Record<string, ReviewState> = {
  APPROVED: "approved",
  REQUEST_CHANGES: "changes_requested",
  COMMENT: "commented",
  PENDING: "pending",
};

export function createGiteaAdapter(options: {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}): GitProviderAdapter {
  const root = options.baseUrl.replace(/\/$/, "");
  const client = new ApiClient({
    baseUrl: `${root}/api/v1`,
    token: options.token,
    authScheme: "token",
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
  const repoPath = (r: RepoRef) =>
    `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;

  return {
    kind: "gitea",

    async probe(): Promise<ProbeResult> {
      const notes: string[] = [];
      const me = await client.get<GUser>("/user");
      let serverVersion: string | null = null;
      try {
        serverVersion = (await client.get<{ version: string }>("/version")).data
          .version;
      } catch {
        notes.push("The server version could not be read.");
      }

      // Gitea publishes its API description: probe what this server really offers instead of assuming.
      const capabilities = { ...NO_CAPABILITIES };
      try {
        const spec = await fetch(`${root}/swagger.v1.json`, {
          signal: AbortSignal.timeout(15_000),
        });
        if (!spec.ok) throw new Error(String(spec.status));
        const paths = Object.keys(
          ((await spec.json()) as { paths: Record<string, unknown> }).paths,
        );
        capabilities.supportsReviewRequestsApi = paths.some((p) =>
          p.endsWith("/pulls/{index}/requested_reviewers"),
        );
        capabilities.supportsWorkflowCheckRuns = paths.some((p) =>
          /\/check-?runs/.test(p),
        );
        capabilities.supportsNativeSecurityAlerts = paths.some((p) =>
          /security|alerts/.test(p),
        );
      } catch {
        notes.push(
          "The API description (swagger.v1.json) is not available, so review requests are assumed unsupported.",
        );
      }
      return { identity: me.data.login, serverVersion, capabilities, notes };
    },

    async listRepositories(orgs) {
      const out: RemoteRepo[] = [];
      const sources = orgs.length
        ? orgs.map((org) => `/orgs/${encodeURIComponent(org)}/repos`)
        : ["/user/repos"];
      for (const source of sources) {
        await client.paginate<{
          id: number;
          name: string;
          owner: GUser;
          default_branch: string;
          private: boolean;
          internal?: boolean;
          archived: boolean;
          html_url: string;
        }>(source, { limit: 50 }, (items) => {
          for (const r of items)
            out.push({
              externalId: String(r.id),
              owner: r.owner.login,
              name: r.name,
              defaultBranch: r.default_branch || "main",
              visibility: r.private
                ? "private"
                : r.internal
                  ? "internal"
                  : "public",
              archived: r.archived,
              url: r.html_url,
            });
        });
      }
      return out;
    },

    async listPullRequests(repo, { state, updatedSince }) {
      const out: RemotePull[] = [];
      // The pull list has no "since" filter, so page newest-first and stop at the cursor.
      await client.paginate<GPull>(
        `${repoPath(repo)}/pulls`,
        { state, sort: "recentupdate", limit: 50 },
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
              merged: p.merged,
              labels: (p.labels ?? []).map((l) => l.name),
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
        dismissed?: boolean;
        submitted_at: string;
      }>(
        `${repoPath(repo)}/pulls/${number}/reviews`,
        { limit: 50 },
        (items) => {
          for (const r of items) {
            if (!r.user) continue;
            out.push({
              person: person(r.user),
              state: r.dismissed
                ? "dismissed"
                : (REVIEW_STATES[r.state] ?? "pending"),
              submittedAt: r.submitted_at,
            });
          }
        },
      );
      return out;
    },

    // Gitea reports CI through commit statuses (including Gitea Actions), not check runs.
    async getChecks(repo, headSha): Promise<RemoteChecks> {
      let statuses: Array<{ status: string }> = [];
      try {
        statuses =
          (
            await client.get<{ statuses: Array<{ status: string }> | null }>(
              `${repoPath(repo)}/commits/${headSha}/status`,
            )
          ).data.statuses ?? [];
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }
      const failing = statuses.filter(
        (s) => s.status === "failure" || s.status === "error",
      ).length;
      const pending = statuses.filter((s) => s.status === "pending").length;
      return {
        total: statuses.length,
        passing: statuses.length - failing - pending,
        failing,
        pending,
        source: "commit_status",
      };
    },

    async listIssues(repo, { state, updatedSince }) {
      const out: RemoteIssue[] = [];
      await client.paginate<GIssue>(
        `${repoPath(repo)}/issues`,
        {
          type: "issues",
          state,
          limit: 50,
          ...(updatedSince ? { since: updatedSince.toISOString() } : {}),
        },
        (items) => {
          for (const i of items) {
            if (i.pull_request) continue;
            out.push({
              number: i.number,
              title: i.title,
              body: i.body ?? "",
              author: person(i.user),
              assignees: (i.assignees ?? []).map(person),
              state: i.state,
              labels: (i.labels ?? []).map((l) => l.name),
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
      // Gitea replaces the assignee list, so send the existing people along with the new ones.
      const current =
        (
          await client.get<{ assignees: GUser[] | null }>(
            `${repoPath(repo)}/issues/${number}`,
          )
        ).data.assignees ?? [];
      const all = [...new Set([...current.map((u) => u.login), ...logins])];
      await client.send("PATCH", `${repoPath(repo)}/issues/${number}`, {
        assignees: all,
      });
    },

    rateLimitRemaining: () => client.remaining,
  };
}
