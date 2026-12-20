import type { Services } from "./services.ts";
import { startSyncScheduler } from "./modules/integrations/scheduler.ts";

export interface WorkerHandle {
  stop: () => Promise<void>;
}

/**
 * Background work. Phase 2: the polling sync scheduler. Webhook ingest, reconciliation, metrics and
 * digests register here in later phases.
 */
export function startWorker(services: Services): WorkerHandle {
  const { logger, config } = services;
  const sync = config.SYNC_ENABLED ? startSyncScheduler(services) : null;
  logger.info(
    {
      sync: config.SYNC_ENABLED,
      intervalSeconds: config.SYNC_INTERVAL_SECONDS,
    },
    "worker started",
  );
  return {
    stop: async () => {
      await sync?.stop();
      logger.info("worker stopped");
    },
  };
}
