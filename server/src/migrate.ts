import { runner } from "node-pg-migrate";
import { loadConfig } from "./config.ts";
import { createLogger } from "./logger.ts";
import { createPool } from "./db/pool.ts";
import { seedDefaults } from "./db/seed.ts";

/** One-shot migration job. node-pg-migrate holds an advisory lock, so parallel runs are safe. */
async function main() {
  const config = loadConfig();
  const logger = createLogger(config);
  logger.info({ dir: config.MIGRATIONS_DIR }, "applying database migrations");
  const applied = await runner({
    databaseUrl: config.DATABASE_URL,
    dir: config.MIGRATIONS_DIR,
    migrationsTable: "pgmigrations",
    direction: "up",
    log: (message: string) => logger.debug(message),
  });
  logger.info(
    { applied: applied.map((migration) => migration.name) },
    "migrations complete",
  );

  // Defaults are data: seeded after migrations, safe to repeat, never overwriting admin changes.
  const pool = createPool(config);
  try {
    await seedDefaults(pool);
    logger.info("default divisions, channels and roles are in place");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
