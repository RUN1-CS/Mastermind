import { makeEntityId } from "@mastermind/contracts";
import {
  createAdapter,
  type GitProviderAdapter,
} from "../../adapters/index.ts";
import { RateLimitError } from "../../adapters/http.ts";
import { latestReviewStates } from "../../adapters/reviews.ts";
import type { RemoteIssue, RemotePull } from "../../adapters/types.ts";
import { decryptSecret } from "../../crypto.ts";
import { postEntityEvent, threadAudience } from "../../db/conversations.ts";
import {
  finishRepoSync,
  patchConnection,
  repoKey,
  upsertDiscoveredRepos,
  upsertIssue,
  upsertPull,
  type ConnectionRow,
  type RepoRow,
} from "../../db/integrations.ts";
import type { Services } from "../../services.ts";

/** A status change goes into the item's thread as a system message, if somebody started one. */
async function announceChanges(
  services: Services,
  entityId: string,
  event: string | null,
  params: Record<string, string>,
) {
  if (!event) return;
  const posted = await postEntityEvent(services.pool, entityId, event, params);
  if (posted)
    await services.publish({
      type: "message.created",
      threadId: posted.threadId,
      channelId: null,
      audience: await threadAudience(services.pool, posted.threadId),
    });
}

export function adapterFor(
  services: Services,
  conn: ConnectionRow,
): GitProviderAdapter {
  return createAdapter(conn.kind, {
    baseUrl: conn.base_url,
    token: decryptSecret(conn.token_enc, services.config.MASTER_KEY),
  });
}

/** Runs async work over a list with a small concurrency limit. */
export async function mapLimit<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]!);
    }),
  );
}

const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi;
export const linkedIssueNumbers = (body: string): number[] => [
  ...new Set([...body.matchAll(CLOSING)].map((m) => Number(m[1]))),
];

export async function discoverRepositories(
  services: Services,
  conn: ConnectionRow,
): Promise<number> {
  const remote = await adapterFor(services, conn).listRepositories(conn.orgs);
  await upsertDiscoveredRepos(services.pool, conn, remote);
  return remote.length;
}

export interface RepoSyncResult {
  pulls: number;
  issues: number;
}

/**
 * One pass over a repository. The first pass takes every open item plus anything closed inside the
 * backfill window; later passes take only what changed since the cursor (with a small overlap).
 * Items that cannot be fully read are skipped and retried next pass, and the cursor does not advance past them.
 */
export async function syncRepository(
  services: Services,
  conn: ConnectionRow,
  repo: RepoRow,
  options: { full?: boolean } = {},
): Promise<RepoSyncResult & { failures: number; startedAt: Date }> {
  const adapter = adapterFor(services, conn);
  const ref = { owner: repo.owner, name: repo.name };
  const startedAt = new Date();
  const overlapMs = 5 * 60_000;
  const backfill = new Date(
    Date.now() - services.config.SYNC_BACKFILL_DAYS * 86_400_000,
  );
  const key = repoKey(conn, repo.external_id);
  let failures = 0;
  // A full pass ignores the cursors: it re-reads every open item, which is how drift and deletions are caught.
  const prCursor = options.full ? null : repo.pr_cursor;
  const issueCursor = options.full ? null : repo.issue_cursor;

  let pulls: RemotePull[];
  if (!prCursor) {
    pulls = [
      ...(await adapter.listPullRequests(ref, {
        state: "open",
        updatedSince: null,
      })),
      ...(await adapter.listPullRequests(ref, {
        state: "closed",
        updatedSince: backfill,
      })),
    ];
  } else {
    pulls = await adapter.listPullRequests(ref, {
      state: "all",
      updatedSince: new Date(prCursor.getTime() - overlapMs),
    });
  }
  await mapLimit(pulls, 4, async (p) => {
    try {
      const [stats, reviews, checks] = await Promise.all([
        adapter.getPullStats(ref, p.number),
        adapter.listReviews(ref, p.number),
        adapter.getChecks(ref, p.headSha),
      ]);
      const entityId = makeEntityId({
        provider: conn.kind,
        repoId: key,
        number: p.number,
      });
      const previous = await upsertPull(services.pool, {
        id: makeEntityId({
          provider: conn.kind,
          repoId: key,
          number: p.number,
        }),
        repoId: repo.id,
        number: p.number,
        title: p.title,
        author: p.author,
        state: p.merged
          ? "merged"
          : p.state === "closed"
            ? "closed"
            : p.draft
              ? "draft"
              : "open",
        labels: p.labels,
        milestone: p.milestone,
        reviewers: latestReviewStates(reviews, p.requestedReviewers),
        checks: {
          total: checks.total,
          passing: checks.passing,
          failing: checks.failing,
          pending: checks.pending,
        },
        checksSource: checks.source,
        additions: stats.additions,
        deletions: stats.deletions,
        changedFiles: stats.changedFiles,
        linkedIssueNumbers: linkedIssueNumbers(p.body),
        headSha: p.headSha,
        url: p.url,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        mergedAt: p.mergedAt,
        closedAt: p.closedAt,
      });
      const state = p.merged
        ? "merged"
        : p.state === "closed"
          ? "closed"
          : p.draft
            ? "draft"
            : "open";
      await announceChanges(
        services,
        entityId,
        previous && previous.state !== state
          ? state === "merged"
            ? "pr_merged"
            : state === "closed"
              ? "pr_closed"
              : ["merged", "closed"].includes(previous.state)
                ? "pr_reopened"
                : null
          : null,
        {},
      );
      if (previous) {
        if (previous.checks.failing === 0 && checks.failing > 0)
          await announceChanges(services, entityId, "checks_failed", {
            count: String(checks.failing),
          });
        else if (
          previous.checks.failing > 0 &&
          checks.failing === 0 &&
          checks.total > 0
        )
          await announceChanges(services, entityId, "checks_passed", {});
      }
    } catch (error) {
      if (error instanceof RateLimitError) throw error; // stop the whole pass; the scheduler waits for the reset
      failures++;
      services.logger.warn(
        { err: error, repo: repo.id, pull: p.number },
        "skipped a pull request that could not be read completely",
      );
    }
  });

  let issues: RemoteIssue[];
  if (!issueCursor) {
    issues = [
      ...(await adapter.listIssues(ref, { state: "open", updatedSince: null })),
      ...(await adapter.listIssues(ref, {
        state: "closed",
        updatedSince: backfill,
      })),
    ];
  } else {
    issues = await adapter.listIssues(ref, {
      state: "all",
      updatedSince: new Date(issueCursor.getTime() - overlapMs),
    });
  }
  for (const i of issues) {
    const issueId = makeEntityId({
      provider: conn.kind,
      repoId: key,
      number: i.number,
    });
    const before = await upsertIssue(services.pool, {
      id: issueId,
      repoId: repo.id,
      number: i.number,
      title: i.title,
      author: i.author,
      assignees: i.assignees,
      state: i.state,
      labels: i.labels,
      milestone: i.milestone,
      url: i.url,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      closedAt: i.closedAt,
    });
    if (before && before.state !== i.state)
      await announceChanges(
        services,
        issueId,
        i.state === "closed" ? "issue_closed" : "issue_reopened",
        {},
      );
  }

  const remaining = adapter.rateLimitRemaining();
  if (remaining !== null)
    await patchConnection(services.pool, conn.id, {
      rate_limit_remaining: remaining,
    });
  return { pulls: pulls.length, issues: issues.length, failures, startedAt };
}

export { finishRepoSync };
