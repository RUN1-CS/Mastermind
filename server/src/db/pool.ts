import { readdirSync } from "node:fs";
import { basename, extname } from "node:path";
import pg from "pg";
import type { Config } from "../config.ts";

export function createPool(config: Pick<Config, "DATABASE_URL">): pg.Pool {
  return new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
  });
}

export async function pingDatabase(pool: pg.Pool): Promise<boolean> {
  try {
    await pool.query("select 1");
    return true;
  } catch {
    return false;
  }
}

/** Names of the migration files shipped with this build, without extension. */
export function listMigrationNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((file) =>
      [".sql", ".js", ".cjs", ".mjs", ".ts"].includes(extname(file)),
    )
    .map((file) => basename(file, extname(file)))
    .sort();
}

/** True when every migration shipped with this build has been applied. */
export async function migrationsCurrent(
  pool: pg.Pool,
  dir: string,
): Promise<boolean> {
  try {
    const { rows } = await pool.query<{ name: string }>(
      "select name from pgmigrations",
    );
    const applied = new Set(rows.map((row) => row.name));
    return listMigrationNames(dir).every((name) => applied.has(name));
  } catch {
    return false;
  }
}
