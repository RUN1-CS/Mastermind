import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { createPool, migrationsCurrent, pingDatabase } from "./db/pool.ts";
import { createLogger } from "./logger.ts";
import { ensureBootstrapProvider } from "./modules/auth/bootstrap.ts";
import { createEventBus } from "./modules/stream/bus.ts";
import { createServices } from "./services.ts";
import { startWorker, type WorkerHandle } from "./worker.ts";

const VERSION = process.env["APP_VERSION"] ?? "0.0.0-dev";

function main() {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);
  if (config.OIDC_ALLOW_INSECURE_HTTP) {
    logger.warn(
      "OIDC_ALLOW_INSECURE_HTTP is on: sign-in traffic to the identity provider is not encrypted. Use only on a network you fully trust.",
    );
  }
  const pool = createPool(config);
  const closers: Array<() => Promise<void>> = [];
  const services = createServices(config, pool, logger);

  if (config.ROLE === "api" || config.ROLE === "all") {
    void ensureBootstrapProvider(services).catch((error) =>
      logger.error(
        { err: error },
        "could not set up the bootstrap identity provider",
      ),
    );
    const bus = createEventBus(services);
    bus.start();
    closers.push(() => bus.stop());
    const app = createApp({
      version: VERSION,
      logger,
      services,
      bus,
      checks: {
        database: () => pingDatabase(pool),
        migrations: () => migrationsCurrent(pool, config.MIGRATIONS_DIR),
      },
    });
    const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
      logger.info({ port: info.port, role: config.ROLE }, "api listening");
    });
    closers.push(() => new Promise((resolve) => server.close(() => resolve())));
  }

  if (config.ROLE === "worker" || config.ROLE === "all") {
    const worker: WorkerHandle = startWorker(services);
    closers.push(() => worker.stop());
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "shutting down");
    await Promise.allSettled(closers.map((close) => close()));
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main();
