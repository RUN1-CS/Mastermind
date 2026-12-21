import { ProviderAuthError, RateLimitError } from "../../adapters/http.ts";
import { listen } from "../../db/events.ts";
import {
  claimDueRepos,
  finishRepoSync,
  getConnection,
  hideMissingItems,
  listConnections,
  patchConnection,
  purgeOldDeliveries,
  type RepoRow,
} from "../../db/integrations.ts";
import type { Services } from "../../services.ts";
import { discoverRepositories, syncRepository } from "./sync.ts";

const TICK_MS = 10_000;
const CONCURRENCY = 3;
const DISCOVERY_EVERY_MS = 60 * 60_000;
const FULL_SYNC_EVERY_MS = 24 * 60 * 60_000;
const WEBHOOK_HEALTHY_MS = 10 * 60_000;

const backoff = (attempts: number) =>
  new Date(Date.now() + Math.min(30_000 * 2 ** attempts, 15 * 60_000));

/** Changes a connection and tells admins' open screens, because its health is worth seeing live. */
async function setConnection(
  services: Services,
  id: string,
  patch: Record<string, unknown>,
) {
  await patchConnection(services.pool, id, patch);
  if ("status" in patch)
    await services.publish({ type: "sync.health", connectionId: id });
}

/** One pass over one repository, then schedule the next one and pause the connection if the provider says so. */
export async function runRepo(
  services: Services,
  repo: RepoRow,
): Promise<void> {
  const conn = await getConnection(services.pool, repo.connection_id);
  if (!conn) return;
  const { config } = services;
  // While webhooks are arriving, polling only has to be a safety net. When they go quiet it speeds up again.
  const webhooksHealthy =
    conn.last_webhook_at !== null &&
    Date.now() - conn.last_webhook_at.getTime() < WEBHOOK_HEALTHY_MS;
  const interval =
    (webhooksHealthy
      ? config.SYNC_SAFETY_INTERVAL_SECONDS
      : config.SYNC_INTERVAL_SECONDS) * 1000;
  const full =
    !repo.last_full_sync_at ||
    Date.now() - repo.last_full_sync_at.getTime() > FULL_SYNC_EVERY_MS;

  try {
    const result = await syncRepository(services, conn, repo, { full });
    const cursor =
      result.failures === 0
        ? result.startedAt
        : (repo.pr_cursor ?? new Date(0));
    if (full && result.failures === 0)
      await hideMissingItems(services.pool, repo.id, result.startedAt);
    await finishRepoSync(services.pool, repo.id, {
      ok: true,
      prCursor: cursor,
      issueCursor: result.startedAt,
      nextAt: new Date(Date.now() + interval),
      full: full && result.failures === 0,
    });
    const recovered = conn.status !== "ok";
    await setConnection(
      services,
      conn.id,
      recovered
        ? {
            status: "ok",
            last_error: null,
            last_success_at: new Date(),
            paused_until: null,
          }
        : { last_success_at: new Date() },
    );
    if (result.pulls > 0 || result.issues > 0 || full) {
      await services.publish({
        type: "entity.updated",
        repoId: repo.id,
        divisionIds: [
          repo.primary_division_id,
          ...repo.watcher_division_ids,
        ].filter((d): d is string => !!d),
        pulls: result.pulls,
        issues: result.issues,
      });
    }
  } catch (error) {
    if (error instanceof RateLimitError) {
      await setConnection(services, conn.id, {
        status: "rate_limited",
        paused_until: error.resetAt,
        last_error: "Rate limit reached; sync resumes after the reset.",
      });
      await finishRepoSync(services.pool, repo.id, {
        ok: false,
        error: "Waiting for the provider rate limit to reset",
        nextAt: error.resetAt,
        countAttempt: false,
      });
    } else if (error instanceof ProviderAuthError) {
      await setConnection(services, conn.id, {
        status: "auth_failed",
        last_error: error.message,
      });
      await finishRepoSync(services.pool, repo.id, {
        ok: false,
        error: error.message,
        nextAt: backoff(6),
        countAttempt: false,
      });
    } else {
      services.logger.warn(
        { err: error, repo: repo.id },
        "repository sync failed",
      );
      await finishRepoSync(services.pool, repo.id, {
        ok: false,
        error: (error as Error).message.slice(0, 300),
        nextAt: backoff(repo.sync_attempts),
        countAttempt: true,
      });
    }
  }
}

export async function discoveryPass(services: Services): Promise<void> {
  for (const conn of await listConnections(services.pool)) {
    if (!conn.enabled || conn.status === "auth_failed") continue;
    if (conn.paused_until && conn.paused_until > new Date()) continue;
    if (
      conn.repos_discovered_at &&
      Date.now() - conn.repos_discovered_at.getTime() < DISCOVERY_EVERY_MS
    )
      continue;
    try {
      await discoverRepositories(services, conn);
    } catch (error) {
      if (error instanceof ProviderAuthError)
        await setConnection(services, conn.id, {
          status: "auth_failed",
          last_error: error.message,
        });
      else if (error instanceof RateLimitError)
        await setConnection(services, conn.id, {
          status: "rate_limited",
          paused_until: error.resetAt,
        });
      else
        services.logger.warn(
          { err: error, connection: conn.id },
          "repository discovery failed",
        );
    }
  }
}

/**
 * Sync worker. The database is the queue, so any number of workers can share the work safely. A timer
 * guarantees progress; a database notification (sent when a webhook arrives) makes it react in seconds.
 */
export function startSyncScheduler(services: Services): {
  stop: () => Promise<void>;
} {
  const running = new Set<Promise<void>>();
  let ticking = false;
  let again = false;
  let stopped = false;
  let lastPurge = 0;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    if (ticking) {
      again = true;
      return;
    } // a wake-up during a pass must not be lost
    ticking = true;
    try {
      await discoveryPass(services);
      const room = CONCURRENCY - running.size;
      if (room > 0) {
        for (const repo of await claimDueRepos(services.pool, room)) {
          const job = runRepo(services, repo)
            .catch((error) =>
              services.logger.error({ err: error }, "sync job crashed"),
            )
            .finally(() => {
              running.delete(job);
              void tick();
            });
          running.add(job);
        }
      }
      if (Date.now() - lastPurge > 60 * 60_000) {
        lastPurge = Date.now();
        await purgeOldDeliveries(services.pool);
      }
    } catch (error) {
      services.logger.error({ err: error }, "sync tick failed");
    } finally {
      ticking = false;
      if (again) {
        again = false;
        void tick();
      }
    }
  };

  const timer = setInterval(() => void tick(), TICK_MS);
  const wake = listen(
    services.pool,
    "mm_sync",
    () => void tick(),
    (error) =>
      services.logger.warn(
        { err: error },
        "sync wake-up listener lost its connection; the timer still drives progress",
      ),
  );
  void tick();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await wake.close();
      await Promise.allSettled(running);
    },
  };
}
