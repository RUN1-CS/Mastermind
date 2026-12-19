import { createHash } from "node:crypto";
import type pg from "pg";
import { transaction, type Db } from "./pool.ts";

/** JSON with sorted keys. PostgreSQL's jsonb reorders keys, so hashes must not depend on key order. */
function canonical(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

function chainHash(
  prev: string,
  at: string,
  actorId: string | null,
  action: string,
  targetType: unknown,
  targetId: unknown,
  before: unknown,
  after: unknown,
) {
  return createHash("sha256")
    .update(
      canonical([
        prev,
        at,
        actorId,
        action,
        targetType ?? null,
        targetId ?? null,
        before ?? null,
        after ?? null,
      ]),
    )
    .digest("hex");
}

export interface AuditEntry {
  actorId: string | null;
  actorLabel: string;
  action: string;
  targetType?: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

/** Appends to the hash-chained audit log. Serialized by an advisory lock so the chain never forks. */
export async function appendAudit(
  pool: pg.Pool,
  entry: AuditEntry,
): Promise<void> {
  await transaction(pool, async (db) => {
    await db.query("select pg_advisory_xact_lock(7001)");
    const last = await db.query<{ hash: string }>(
      "select hash from audit_log order by audit_log.id desc limit 1",
    );
    const prev = last.rows[0]?.hash ?? "genesis";
    const at = new Date().toISOString();
    const hash = chainHash(
      prev,
      at,
      entry.actorId,
      entry.action,
      entry.targetType,
      entry.targetId,
      entry.before,
      entry.after,
    );
    await db.query(
      `insert into audit_log (at, actor_id, actor_label, action, target_type, target_id, before, after, ip, prev_hash, hash)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        at,
        entry.actorId,
        entry.actorLabel,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === undefined ? null : JSON.stringify(entry.after),
        entry.ip ?? null,
        prev,
        hash,
      ],
    );
  });
}

export interface AuditRow {
  id: string;
  at: string;
  actor_label: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
}

export async function listAudit(db: Db, limit: number): Promise<AuditRow[]> {
  const { rows } = await db.query<AuditRow>(
    "select id::text, at, actor_label, action, target_type, target_id from audit_log order by audit_log.id desc limit $1",
    [limit],
  );
  return rows;
}

/** Recomputes the chain; returns the id of the first broken row, or null when intact. */
export async function verifyAuditChain(db: Db): Promise<string | null> {
  const { rows } = await db.query<{
    id: string;
    at: Date;
    actor_id: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    before: unknown;
    after: unknown;
    prev_hash: string;
    hash: string;
  }>(
    "select id::text, at, actor_id, action, target_type, target_id, before, after, prev_hash, hash from audit_log order by audit_log.id",
  );
  let prev = "genesis";
  for (const row of rows) {
    const expected = chainHash(
      prev,
      row.at.toISOString(),
      row.actor_id,
      row.action,
      row.target_type,
      row.target_id,
      row.before,
      row.after,
    );
    if (row.prev_hash !== prev || row.hash !== expected) return row.id;
    prev = row.hash;
  }
  return null;
}
