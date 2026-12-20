import { ProviderAuthError, RateLimitError } from "../../adapters/http.ts";
import {
  claimDueRepos,
  finishRepoSync,
  getConnection,
  listConnections,
  patchConnection,
  type RepoRow,
} from "../../db/integrations.ts";
import type { Services } from "../../services.ts";
import { discoverRepositories, syncRepository } from "./sync.ts";

const TICK_MS = 10_000;
const CONCURRENCY = 3;
const DISCOVERY_EVERY_MS = 60 * 60_000;

const backoff = (attempts: number) =>
  new Date(Date.now() + Math.min(30_000 * 2 ** attempts, 15 * 60_000));

/** Handles the outcome of one repository pass: schedule the next one, and pause the connection when a limit or bad token says so. */
async function runRepo(services: Services, repo: RepoRow): Promise<void> {
  const conn = await getConnection(services.pool, repo.connection_id);
  if (!conn) return;
  const interval = services.config.SYNC_INTERVAL_SECONDS * 1000;
  try {
    const result = await syncRepository(services, conn, repo);
    const cursor =
      result.failures === 0
        ? result.startedAt
        : (repo.pr_cursor ?? new Date(0));
    await finishRepoSync(services.pool, repo.id, {
      ok: true,
      prCursor: cursor,
      issueCursor: result.startedAt,
      nextAt: new Date(Date.now() + interval),
    });
    await patchConnection(services.pool, conn.id, {
      status: "ok",
      last_error: null,
      last_success_at: new Date(),
      paused_until: null,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      await patchConnection(services.pool, conn.id, {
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
      await patchConnection(services.pool, conn.id, {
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

async function discoveryPass(services: Services): Promise<void> {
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
        await patchConnection(services.pool, conn.id, {
          status: "auth_failed",
          last_error: error.message,
        });
      else if (error instanceof RateLimitError)
        await patchConnection(services.pool, conn.id, {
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

/** Polling sync: the database is the queue, so any number of worker processes can share the work safely. */
export function startSyncScheduler(services: Services): {
  stop: () => Promise<void>;
} {
  const running = new Set<Promise<void>>();
  let ticking = false;
  let stopped = false;

  const tick = async () => {
    if (ticking || stopped) return;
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
            .finally(() => running.delete(job));
          running.add(job);
        }
      }
    } catch (error) {
      services.logger.error({ err: error }, "sync tick failed");
    } finally {
      ticking = false;
    }
  };

  const timer = setInterval(() => void tick(), TICK_MS);
  void tick();
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await Promise.allSettled(running);
    },
  };
}

export { runRepo, discoveryPass };
