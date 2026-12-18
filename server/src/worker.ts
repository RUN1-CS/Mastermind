import type { Logger } from "pino";

export interface WorkerHandle {
  stop: () => Promise<void>;
}

/**
 * Job runner. Phase 0 has no jobs yet: the sync, ingest, reconciliation, metrics and digest
 * handlers register here in later phases (PostgreSQL-backed queue).
 */
export function startWorker(logger: Logger): WorkerHandle {
  logger.info("worker started (no job handlers registered yet)");
  return {
    stop: async () => {
      logger.info("worker stopped");
    },
  };
}
