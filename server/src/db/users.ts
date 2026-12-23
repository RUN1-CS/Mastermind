import type { Db } from "./pool.ts";

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  locale: "en" | "ja" | null;
  disabled: boolean;
  created_at: Date;
  last_login_at: Date | null;
}

export async function findUserByIdentity(
  db: Db,
  issuer: string,
  subject: string,
) {
  const { rows } = await db.query<UserRow>(
    "select u.* from users u join identities i on i.user_id = u.id where i.issuer = $1 and i.subject = $2",
    [issuer, subject],
  );
  return rows[0] ?? null;
}

export async function findUserByEmail(db: Db, email: string) {
  const { rows } = await db.query<UserRow>(
    "select * from users where lower(email) = lower($1)",
    [email],
  );
  return rows[0] ?? null;
}

export async function getUser(db: Db, id: string) {
  const { rows } = await db.query<UserRow>(
    "select * from users where id = $1",
    [id],
  );
  return rows[0] ?? null;
}

export async function createUser(
  db: Db,
  input: { email: string; displayName: string; locale: "en" | "ja" | null },
) {
  const { rows } = await db.query<UserRow>(
    "insert into users (email, display_name, locale) values ($1, $2, $3) returning *",
    [input.email, input.displayName, input.locale],
  );
  return rows[0]!;
}

export async function linkIdentity(
  db: Db,
  input: {
    userId: string;
    providerId: string;
    issuer: string;
    subject: string;
  },
) {
  await db.query(
    "insert into identities (user_id, provider_id, issuer, subject) values ($1, $2, $3, $4) on conflict (issuer, subject) do nothing",
    [input.userId, input.providerId, input.issuer, input.subject],
  );
}

export async function recordLogin(db: Db, userId: string, displayName: string) {
  await db.query(
    "update users set last_login_at = now(), display_name = $2 where id = $1",
    [userId, displayName],
  );
}

export async function listUsers(db: Db) {
  const { rows } = await db.query<UserRow>(
    "select * from users order by lower(email)",
  );
  return rows;
}

export async function setDisabled(db: Db, id: string, disabled: boolean) {
  await db.query("update users set disabled = $2 where id = $1", [
    id,
    disabled,
  ]);
}

export async function setUserLocale(db: Db, id: string, locale: "en" | "ja") {
  await db.query("update users set locale = $2 where id = $1", [id, locale]);
}

/** A minimal directory for pickers. Names only: email addresses are not shown to everyone. */
export async function searchPeople(db: Db, query: string, limit: number) {
  const { rows } = await db.query<{ id: string; display_name: string }>(
    `select id, display_name from users where not disabled and ($1 = '' or display_name ilike $2 or email ilike $2) order by lower(display_name) limit $3`,
    [query, `%${query.replace(/[%_\\]/g, "\\$&")}%`, limit],
  );
  return rows.map((r) => ({ id: r.id, displayName: r.display_name }));
}
