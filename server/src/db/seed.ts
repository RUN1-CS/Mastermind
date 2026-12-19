import type pg from "pg";
import {
  DEFAULTS_VERSION,
  DEFAULT_CHANNELS,
  DEFAULT_DIVISIONS,
  DEFAULT_ROLES,
  DEFAULT_ROLE_FOR_NEW_USERS,
} from "../seed/defaults.ts";
import { transaction, type Db } from "./pool.ts";

async function seedRoles(db: Db) {
  for (const role of DEFAULT_ROLES) {
    const { rows } = await db.query<{ id: string }>(
      `insert into roles (key, name, builtin) values ($1, $2, true)
       on conflict (key) do update set builtin = true returning id`,
      [role.key, JSON.stringify(role.name)],
    );
    const roleId = rows[0]!.id;
    // Built-in roles gain new default permissions but never lose ones an admin added.
    for (const permission of role.permissions) {
      await db.query(
        "insert into role_permissions (role_id, permission) values ($1, $2) on conflict do nothing",
        [roleId, permission],
      );
    }
  }
}

async function seedDivisions(db: Db) {
  for (const [index, division] of DEFAULT_DIVISIONS.entries()) {
    const existing = await db.query<{
      id: string;
      modified: boolean;
      default_version: number;
    }>(
      "select id, modified, default_version from divisions where default_key = $1",
      [division.key],
    );
    const row = existing.rows[0];
    const values = [
      division.slug,
      JSON.stringify(division.name),
      JSON.stringify(division.description),
      division.accent,
      division.icon,
    ];
    if (!row) {
      await db.query(
        `insert into divisions (key, slug, name, description, accent, icon, sort_order, default_key, default_version)
         values ($6, $1, $2, $3, $4, $5, $7, $6, $8)`,
        [...values, division.key, (index + 1) * 10, DEFAULTS_VERSION],
      );
    } else if (!row.modified && row.default_version < DEFAULTS_VERSION) {
      await db.query(
        "update divisions set slug = $1, name = $2, description = $3, accent = $4, icon = $5, default_version = $7, updated_at = now() where id = $6",
        [...values, row.id, DEFAULTS_VERSION],
      );
    }
  }
}

async function seedChannels(db: Db) {
  const orderByDivision = new Map<string | null, number>();
  for (const channel of DEFAULT_CHANNELS) {
    const order = (orderByDivision.get(channel.division) ?? 0) + 10;
    orderByDivision.set(channel.division, order);
    const division = channel.division
      ? (
          await db.query<{ id: string }>(
            "select id from divisions where default_key = $1",
            [channel.division],
          )
        ).rows[0]
      : null;
    if (channel.division && !division) continue;
    const existing = await db.query<{
      id: string;
      modified: boolean;
      default_version: number;
    }>(
      "select id, modified, default_version from channels where default_key = $1",
      [channel.key],
    );
    const row = existing.rows[0];
    if (!row) {
      await db.query(
        `insert into channels (key, division_id, slug, name, charter, kind, view_permission, sort_order, default_key, default_version)
         values ($1, $2, $1, $3, $4, $5, $6, $7, $1, $8)`,
        [
          channel.key,
          division?.id ?? null,
          JSON.stringify(channel.name),
          JSON.stringify(channel.charter),
          channel.kind,
          channel.viewPermission,
          order,
          DEFAULTS_VERSION,
        ],
      );
    } else if (!row.modified && row.default_version < DEFAULTS_VERSION) {
      await db.query(
        "update channels set name = $1, charter = $2, kind = $3, view_permission = $4, default_version = $6, updated_at = now() where id = $5",
        [
          JSON.stringify(channel.name),
          JSON.stringify(channel.charter),
          channel.kind,
          channel.viewPermission,
          row.id,
          DEFAULTS_VERSION,
        ],
      );
    }
  }
}

/** Idempotent: safe to run on every deploy. Never overwrites what an admin changed. */
export async function seedDefaults(pool: pg.Pool): Promise<void> {
  await transaction(pool, async (db) => {
    await db.query("select pg_advisory_xact_lock(7002)");
    await seedRoles(db);
    await seedDivisions(db);
    await seedChannels(db);
    await db.query(
      `insert into settings (key, value) values ('access.defaultRole', $1) on conflict (key) do nothing`,
      [JSON.stringify({ role: DEFAULT_ROLE_FOR_NEW_USERS })],
    );
  });
}
