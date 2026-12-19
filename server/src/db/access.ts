import type {
  Assignment,
  Grant,
  Permission,
  Role,
  Scope,
} from "@mastermind/contracts";
import type { Db } from "./pool.ts";

export async function loadGrants(
  db: Db,
  userId: string,
  groups: string[],
): Promise<Grant[]> {
  const { rows } = await db.query<{
    permission: Permission;
    scope_type: Scope["type"];
    scope_id: string | null;
  }>(
    `select rp.permission, a.scope_type, a.scope_id
       from role_assignments a join role_permissions rp on rp.role_id = a.role_id
      where (a.subject_type = 'user' and a.subject_id = $1)
         or (a.subject_type = 'group' and a.subject_id = any($2))`,
    [userId, groups],
  );
  return rows.map((row) => ({
    permission: row.permission,
    scope: { type: row.scope_type, id: row.scope_id } as Scope,
  }));
}

export async function listRoles(db: Db): Promise<Role[]> {
  const { rows } = await db.query<{
    id: string;
    key: string;
    name: Role["name"];
    builtin: boolean;
    permissions: Permission[];
  }>(
    `select r.id, r.key, r.name, r.builtin,
            coalesce(array_agg(rp.permission order by rp.permission) filter (where rp.permission is not null), '{}') as permissions
       from roles r left join role_permissions rp on rp.role_id = r.id
      group by r.id order by r.builtin desc, r.key`,
  );
  return rows;
}

export async function findRoleByKey(db: Db, key: string) {
  const { rows } = await db.query<{ id: string }>(
    "select id from roles where key = $1",
    [key],
  );
  return rows[0] ?? null;
}

type AssignmentRow = {
  id: string;
  subject_type: "user" | "group";
  subject_id: string;
  role_id: string;
  scope_type: Scope["type"];
  scope_id: string | null;
};
const toAssignment = (row: AssignmentRow): Assignment => ({
  id: row.id,
  subjectType: row.subject_type,
  subjectId: row.subject_id,
  roleId: row.role_id,
  scope: { type: row.scope_type, id: row.scope_id } as Scope,
});

export async function listAssignments(db: Db): Promise<Assignment[]> {
  const { rows } = await db.query<AssignmentRow>(
    "select id, subject_type, subject_id, role_id, scope_type, scope_id from role_assignments order by created_at",
  );
  return rows.map(toAssignment);
}

export async function getAssignment(db: Db, id: string) {
  const { rows } = await db.query<AssignmentRow>(
    "select id, subject_type, subject_id, role_id, scope_type, scope_id from role_assignments where id = $1",
    [id],
  );
  return rows[0] ? toAssignment(rows[0]) : null;
}

/** Returns false if the identical assignment already exists. */
export async function addAssignment(
  db: Db,
  input: Omit<Assignment, "id">,
  createdBy: string | null,
): Promise<Assignment | null> {
  const { rows } = await db.query<AssignmentRow>(
    `insert into role_assignments (subject_type, subject_id, role_id, scope_type, scope_id, created_by)
     values ($1, $2, $3, $4, $5, $6) on conflict do nothing
     returning id, subject_type, subject_id, role_id, scope_type, scope_id`,
    [
      input.subjectType,
      input.subjectId,
      input.roleId,
      input.scope.type,
      input.scope.id,
      createdBy,
    ],
  );
  return rows[0] ? toAssignment(rows[0]) : null;
}

export async function removeAssignment(db: Db, id: string) {
  await db.query("delete from role_assignments where id = $1", [id]);
}

/** Enabled users who are org admins through a direct assignment. Used to protect the last admin. */
export async function countDirectOrgAdmins(
  db: Db,
  excludingAssignmentId?: string,
): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `select count(distinct u.id)::int as n
       from role_assignments a
       join roles r on r.id = a.role_id and r.key = 'org_admin'
       join users u on a.subject_type = 'user' and a.subject_id = u.id::text and not u.disabled
      where a.scope_type = 'org' and ($1::uuid is null or a.id <> $1)`,
    [excludingAssignmentId ?? null],
  );
  return rows[0]!.n;
}

export async function getSetting<T>(db: Db, key: string): Promise<T | null> {
  const { rows } = await db.query<{ value: T }>(
    "select value from settings where key = $1",
    [key],
  );
  return rows[0]?.value ?? null;
}
