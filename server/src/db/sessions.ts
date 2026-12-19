import type { Db } from "./pool.ts";
import type { UserRow } from "./users.ts";

export async function createSession(
  db: Db,
  input: {
    id: string;
    userId: string;
    groups: string[];
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
    userAgent: string | null;
    ip: string | null;
  },
) {
  await db.query(
    `insert into sessions (id, user_id, groups, expires_at, absolute_expires_at, user_agent, ip)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.id,
      input.userId,
      input.groups,
      input.idleExpiresAt,
      input.absoluteExpiresAt,
      input.userAgent,
      input.ip,
    ],
  );
}

export interface ActiveSession {
  session_id: string;
  groups: string[];
  last_seen_at: Date;
  user: UserRow;
}

/** A session is active while it is inside both its idle and absolute lifetime and its user is not disabled. */
export async function findActiveSession(
  db: Db,
  id: string,
): Promise<ActiveSession | null> {
  const { rows } = await db.query<
    UserRow & { session_id: string; groups: string[]; last_seen_at: Date }
  >(
    `select u.*, s.id as session_id, s.groups, s.last_seen_at
       from sessions s join users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now() and s.absolute_expires_at > now() and not u.disabled`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  const { session_id, groups, last_seen_at, ...user } = row;
  return { session_id, groups, last_seen_at, user: user as UserRow };
}

export async function touchSession(db: Db, id: string, idleExpiresAt: Date) {
  await db.query(
    "update sessions set last_seen_at = now(), expires_at = least($2, absolute_expires_at) where id = $1",
    [id, idleExpiresAt],
  );
}

export async function deleteSession(db: Db, id: string) {
  await db.query("delete from sessions where id = $1", [id]);
}

export async function deleteUserSessions(db: Db, userId: string) {
  await db.query("delete from sessions where user_id = $1", [userId]);
}

export async function purgeExpired(db: Db) {
  await db.query(
    "delete from sessions where expires_at < now() or absolute_expires_at < now()",
  );
  await db.query("delete from oidc_flows where expires_at < now()");
}
