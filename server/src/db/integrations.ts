import type {
  CapabilityFlags,
  ConnectionStatus,
  IssueListItem,
  ProviderKind,
  PullRequestListItem,
  ReviewState,
} from "@mastermind/contracts";
import { EMPTY_SIGNALS, makeEntityId } from "@mastermind/contracts";
import type { Db } from "./pool.ts";

export interface ConnectionRow {
  id: string;
  kind: ProviderKind;
  name: string;
  base_url: string;
  orgs: string[];
  enabled: boolean;
  token_enc: string;
  write_token_enc: string | null;
  token_identity: string | null;
  server_version: string | null;
  capabilities: CapabilityFlags | null;
  probe_notes: string[];
  status: ConnectionStatus;
  last_error: string | null;
  last_success_at: Date | null;
  paused_until: Date | null;
  rate_limit_remaining: number | null;
  repos_discovered_at: Date | null;
  webhook_secret_enc: string | null;
  last_webhook_at: Date | null;
}
export type ConnectionAdminRow = ConnectionRow & {
  repo_count: number;
  syncing_repo_count: number;
  oldest_sync_at: Date | null;
};

export async function listConnections(db: Db): Promise<ConnectionAdminRow[]> {
  const { rows } = await db.query<ConnectionAdminRow>(
    `select c.*, (select count(*)::int from repositories r where r.connection_id = c.id and not r.gone) as repo_count,
            (select count(*)::int from repositories r where r.connection_id = c.id and r.sync_enabled and not r.gone) as syncing_repo_count,
            (select min(r.last_synced_at) from repositories r where r.connection_id = c.id and r.sync_enabled and not r.gone) as oldest_sync_at
       from connections c order by lower(c.name)`,
  );
  return rows;
}
export async function getConnection(db: Db, id: string) {
  const { rows } = await db.query<ConnectionRow>(
    "select * from connections where id = $1",
    [id],
  );
  return rows[0] ?? null;
}
export async function insertConnection(
  db: Db,
  c: {
    kind: ProviderKind;
    name: string;
    baseUrl: string;
    orgs: string[];
    tokenEnc: string;
    writeTokenEnc: string | null;
    identity: string;
    serverVersion: string | null;
    capabilities: CapabilityFlags;
    notes: string[];
  },
) {
  const { rows } = await db.query<ConnectionRow>(
    `insert into connections (kind, name, base_url, orgs, token_enc, write_token_enc, token_identity, server_version, capabilities, probe_notes, status, last_success_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ok', now()) returning *`,
    [
      c.kind,
      c.name,
      c.baseUrl,
      c.orgs,
      c.tokenEnc,
      c.writeTokenEnc,
      c.identity,
      c.serverVersion,
      JSON.stringify(c.capabilities),
      c.notes,
    ],
  );
  return rows[0]!;
}
export async function patchConnection(
  db: Db,
  id: string,
  patch: Record<string, unknown>,
) {
  const entries = Object.entries(patch);
  if (!entries.length) return;
  const sets = entries.map(([key], i) => `${key} = $${i + 2}`).join(", ");
  await db.query(
    `update connections set ${sets}, updated_at = now() where id = $1`,
    [
      id,
      ...entries.map(([, v]) =>
        v !== null &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        !(v instanceof Date)
          ? JSON.stringify(v)
          : v,
      ),
    ],
  );
}
export async function deleteConnection(db: Db, id: string) {
  await db.query("delete from connections where id = $1", [id]);
}

/** GitHub.com repository IDs are globally unique; every other server gets a connection prefix so two servers never collide. */
export function repoKey(
  conn: Pick<ConnectionRow, "id" | "kind" | "base_url">,
  externalId: string,
): string {
  const dotCom =
    conn.kind === "github" && new URL(conn.base_url).hostname === "github.com";
  return dotCom ? externalId : `${conn.id.slice(0, 8)}-${externalId}`;
}

export interface RepoRow {
  id: string;
  connection_id: string;
  external_id: string;
  owner: string;
  name: string;
  default_branch: string;
  visibility: "public" | "internal" | "private";
  archived: boolean;
  url: string;
  primary_division_id: string | null;
  watcher_division_ids: string[];
  sync_enabled: boolean;
  gone: boolean;
  next_sync_at: Date | null;
  sync_attempts: number;
  pr_cursor: Date | null;
  issue_cursor: Date | null;
  last_synced_at: Date | null;
  last_error: string | null;
  resync_requested: boolean;
  last_full_sync_at: Date | null;
}

export async function upsertDiscoveredRepos(
  db: Db,
  conn: ConnectionRow,
  remote: Array<{
    externalId: string;
    owner: string;
    name: string;
    defaultBranch: string;
    visibility: RepoRow["visibility"];
    archived: boolean;
    url: string;
  }>,
) {
  for (const r of remote) {
    const id = makeEntityId({
      provider: conn.kind,
      repoId: repoKey(conn, r.externalId),
      number: "repo",
    });
    await db.query(
      `insert into repositories (id, connection_id, external_id, owner, name, default_branch, visibility, archived, url)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (connection_id, external_id) do update set owner = $4, name = $5, default_branch = $6, visibility = $7, archived = $8, url = $9, gone = false`,
      [
        id,
        conn.id,
        r.externalId,
        r.owner,
        r.name,
        r.defaultBranch,
        r.visibility,
        r.archived,
        r.url,
      ],
    );
  }
  // Repositories that vanished from the provider (deleted, renamed away, access removed) stop syncing but keep their history.
  await db.query(
    "update repositories set gone = true where connection_id = $1 and not (external_id = any($2))",
    [conn.id, remote.map((r) => r.externalId)],
  );
  await db.query(
    "update connections set repos_discovered_at = now() where id = $1",
    [conn.id],
  );
}

export interface AdminRepoRow extends RepoRow {
  kind: ProviderKind;
  open_prs: number;
  open_issues: number;
}
export async function listAdminRepos(db: Db, connectionId?: string) {
  const { rows } = await db.query<AdminRepoRow>(
    `select r.*, c.kind,
            (select count(*)::int from pull_requests p where p.repo_id = r.id and p.deleted_at is null and p.state in ('open','draft')) as open_prs,
            (select count(*)::int from issues i where i.repo_id = r.id and i.deleted_at is null and i.state = 'open') as open_issues
       from repositories r join connections c on c.id = r.connection_id
      where not r.gone and ($1::uuid is null or r.connection_id = $1) order by lower(r.owner), lower(r.name)`,
    [connectionId ?? null],
  );
  return rows;
}
export async function getRepo(db: Db, id: string) {
  const { rows } = await db.query<RepoRow>(
    "select * from repositories where id = $1",
    [id],
  );
  return rows[0] ?? null;
}
export async function patchRepo(
  db: Db,
  id: string,
  patch: {
    primaryDivisionId?: string | null;
    watcherDivisionIds?: string[];
    syncEnabled?: boolean;
  },
) {
  await db.query(
    `update repositories set
       primary_division_id = case when $2::boolean then $3::uuid else primary_division_id end,
       watcher_division_ids = coalesce($4::uuid[], watcher_division_ids),
       sync_enabled = coalesce($5::boolean, sync_enabled),
       next_sync_at = case when coalesce($5::boolean, sync_enabled) and not sync_enabled then now() else next_sync_at end
     where id = $1`,
    [
      id,
      patch.primaryDivisionId !== undefined,
      patch.primaryDivisionId ?? null,
      patch.watcherDivisionIds ?? null,
      patch.syncEnabled ?? null,
    ],
  );
}
export async function requestSyncNow(db: Db, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `update repositories set next_sync_at = now() where id = $1 and sync_enabled and (last_synced_at is null or last_synced_at < now() - interval '60 seconds')`,
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** Claims repositories that are due, so two worker processes never sync the same one. */
export async function claimDueRepos(db: Db, limit: number) {
  const { rows } = await db.query<RepoRow>(
    `update repositories r set sync_locked_until = now() + interval '10 minutes', resync_requested = false
      where r.id in (
        select r2.id from repositories r2 join connections c on c.id = r2.connection_id
         where r2.sync_enabled and not r2.gone and c.enabled and c.status <> 'auth_failed'
           and (c.paused_until is null or c.paused_until < now())
           and coalesce(r2.next_sync_at, now()) <= now() and (r2.sync_locked_until is null or r2.sync_locked_until < now())
         order by coalesce(r2.next_sync_at, now()) limit $1 for update of r2 skip locked)
      returning r.*`,
    [limit],
  );
  return rows;
}
export async function finishRepoSync(
  db: Db,
  id: string,
  result:
    | {
        ok: true;
        prCursor: Date;
        issueCursor: Date;
        nextAt: Date;
        full: boolean;
      }
    | { ok: false; error: string; nextAt: Date; countAttempt: boolean },
) {
  // A webhook that arrived during the pass asks for another one straight away.
  if (result.ok) {
    await db.query(
      `update repositories set pr_cursor = $2, issue_cursor = $3, next_sync_at = case when resync_requested then now() + interval '2 seconds' else $4 end,
              last_synced_at = now(), last_full_sync_at = case when $5 then now() else last_full_sync_at end, last_error = null, sync_attempts = 0, sync_locked_until = null where id = $1`,
      [id, result.prCursor, result.issueCursor, result.nextAt, result.full],
    );
  } else {
    await db.query(
      `update repositories set next_sync_at = $2, last_error = $3, sync_attempts = sync_attempts + $4, sync_locked_until = null where id = $1`,
      [id, result.nextAt, result.error, result.countAttempt ? 1 : 0],
    );
  }
}

/** Open items this full pass did not see any more were deleted or moved upstream: hide them. */
export async function hideMissingItems(
  db: Db,
  repoId: string,
  passStartedAt: Date,
): Promise<number> {
  const pulls = await db.query(
    `update pull_requests set deleted_at = now() where repo_id = $1 and deleted_at is null and state in ('open','draft') and synced_at < $2`,
    [repoId, passStartedAt],
  );
  const issues = await db.query(
    `update issues set deleted_at = now() where repo_id = $1 and deleted_at is null and state = 'open' and synced_at < $2`,
    [repoId, passStartedAt],
  );
  return (pulls.rowCount ?? 0) + (issues.rowCount ?? 0);
}

export async function recordWebhook(
  db: Db,
  d: {
    connectionId: string;
    deliveryId: string;
    event: string;
    repoExternalId: string | null;
    outcome: string;
  },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into webhook_deliveries (connection_id, delivery_id, event, repo_external_id, outcome) values ($1,$2,$3,$4,$5) on conflict do nothing`,
    [d.connectionId, d.deliveryId, d.event, d.repoExternalId, d.outcome],
  );
  return (rowCount ?? 0) > 0;
}
export async function purgeOldDeliveries(db: Db) {
  await db.query(
    `delete from webhook_deliveries where received_at < now() - interval '7 days'`,
  );
}

/** Marks a repository for an immediate pass. Returns its id and division ids when it is being synced. */
export async function requestResync(
  db: Db,
  connectionId: string,
  externalId: string,
) {
  const { rows } = await db.query<{ id: string }>(
    `update repositories set resync_requested = true, next_sync_at = case when sync_locked_until is null or sync_locked_until < now() then now() else next_sync_at end
      where connection_id = $1 and external_id = $2 and sync_enabled and not gone returning id`,
    [connectionId, externalId],
  );
  return rows[0]?.id ?? null;
}

export interface PullRow {
  id: string;
  repoId: string;
  number: number;
  title: string;
  author: unknown;
  state: "draft" | "open" | "merged" | "closed";
  labels: string[];
  milestone: string | null;
  reviewers: Array<{ person: unknown; state: ReviewState }>;
  checks: { total: number; passing: number; failing: number; pending: number };
  checksSource: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  linkedIssueNumbers: number[];
  headSha: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
}
export async function upsertPull(
  db: Db,
  p: PullRow,
): Promise<{
  state: string;
  checks: { failing: number; total: number };
} | null> {
  const previous =
    (
      await db.query<{
        state: string;
        checks: { failing: number; total: number };
      }>("select state, checks from pull_requests where id = $1", [p.id])
    ).rows[0] ?? null;
  await db.query(
    `insert into pull_requests (id, repo_id, number, title, author, state, labels, milestone, reviewers, checks, checks_source, additions, deletions, changed_files, linked_issue_numbers, head_sha, url, created_at, updated_at, merged_at, closed_at, synced_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21, now())
     on conflict (id) do update set title=$4, author=$5, state=$6, labels=$7, milestone=$8, reviewers=$9, checks=$10, checks_source=$11, additions=$12, deletions=$13,
       changed_files=$14, linked_issue_numbers=$15, head_sha=$16, url=$17, updated_at=$19, merged_at=$20, closed_at=$21, synced_at=now(), deleted_at=null`,
    [
      p.id,
      p.repoId,
      p.number,
      p.title,
      JSON.stringify(p.author),
      p.state,
      p.labels,
      p.milestone,
      JSON.stringify(p.reviewers),
      JSON.stringify(p.checks),
      p.checksSource,
      p.additions,
      p.deletions,
      p.changedFiles,
      p.linkedIssueNumbers,
      p.headSha,
      p.url,
      p.createdAt,
      p.updatedAt,
      p.mergedAt,
      p.closedAt,
    ],
  );
  return previous;
}
export interface IssueRow {
  id: string;
  repoId: string;
  number: number;
  title: string;
  author: unknown;
  assignees: unknown[];
  state: "open" | "closed";
  labels: string[];
  milestone: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}
export async function upsertIssue(
  db: Db,
  i: IssueRow,
): Promise<{ state: string } | null> {
  const previous =
    (
      await db.query<{ state: string }>(
        "select state from issues where id = $1",
        [i.id],
      )
    ).rows[0] ?? null;
  await db.query(
    `insert into issues (id, repo_id, number, title, author, assignees, state, labels, milestone, url, created_at, updated_at, closed_at, synced_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now())
     on conflict (id) do update set title=$4, author=$5, assignees=$6, state=$7, labels=$8, milestone=$9, url=$10, updated_at=$12, closed_at=$13, synced_at=now(), deleted_at=null`,
    [
      i.id,
      i.repoId,
      i.number,
      i.title,
      JSON.stringify(i.author),
      JSON.stringify(i.assignees),
      i.state,
      i.labels,
      i.milestone,
      i.url,
      i.createdAt,
      i.updatedAt,
      i.closedAt,
    ],
  );
  return previous;
}

type ListedRow = Record<string, any>; // eslint-disable-line

export interface ListFilter {
  divisionIds: string[];
  provider?: string | undefined;
  state?: string | undefined;
  q?: string | undefined;
  label?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

const encodeCursor = (updatedAt: string, id: string) =>
  Buffer.from(JSON.stringify([updatedAt, id])).toString("base64url");
function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString());
    return Array.isArray(v) &&
      typeof v[0] === "string" &&
      typeof v[1] === "string"
      ? [v[0], v[1]]
      : null;
  } catch {
    return null;
  }
}

function listWhere(
  f: ListFilter,
  table: "p" | "i",
  openStates: string,
  params: unknown[],
) {
  const where = [
    `${table}.deleted_at is null and not r.gone and r.sync_enabled and (r.primary_division_id = any($1::uuid[]) or r.watcher_division_ids && $1::uuid[])`,
  ];
  params.push(f.divisionIds);
  if (f.provider) {
    params.push(f.provider);
    where.push(`c.kind = $${params.length}`);
  }
  if (f.q) {
    params.push(`%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
    where.push(`${table}.title ilike $${params.length}`);
  }
  if (f.label) {
    params.push(f.label);
    where.push(`$${params.length} = any(${table}.labels)`);
  }
  const scope = where.join(" and ");
  // The count query reuses only the scope, so remember how many parameters it needs.
  const scopeParams = params.length;
  const state =
    f.state && f.state !== "all"
      ? f.state === "open"
        ? `${table}.state in ${openStates}`
        : (params.push(f.state), `${table}.state = $${params.length}`)
      : "true";
  return { scope, state, scopeParams };
}

async function lastSynced(db: Db, divisionIds: string[]) {
  const { rows } = await db.query<{ at: Date | null }>(
    `select max(last_synced_at) as at from repositories where sync_enabled and not gone and (primary_division_id = any($1::uuid[]) or watcher_division_ids && $1::uuid[])`,
    [divisionIds],
  );
  return rows[0]?.at?.toISOString() ?? null;
}
async function providersIn(db: Db, divisionIds: string[]) {
  const { rows } = await db.query<{
    kind: ProviderKind;
    capabilities: CapabilityFlags | null;
  }>(
    `select distinct c.kind, c.capabilities from repositories r join connections c on c.id = r.connection_id
      where r.sync_enabled and not r.gone and (r.primary_division_id = any($1::uuid[]) or r.watcher_division_ids && $1::uuid[])`,
    [divisionIds],
  );
  return rows.map((r) => ({ provider: r.kind, capabilities: r.capabilities }));
}

const ENTITY_THREAD_SQL = `left join threads t on t.entity_id = ID_COLUMN`;
const THREAD_COLUMNS = `t.id as thread_id, (select count(*)::int from messages m where m.thread_id = t.id and m.kind = 'user' and m.deleted_at is null) as thread_messages`;
const threadRef = (row: ListedRow) =>
  row.thread_id
    ? {
        id: row.thread_id as string,
        messageCount: row.thread_messages as number,
      }
    : null;

export function mapPull(p: ListedRow): PullRequestListItem {
  return {
    id: p.id,
    repoId: p.rid,
    number: p.number,
    title: p.title,
    author: p.author,
    state: p.state,
    reviewers: p.reviewers,
    checksSummary: p.checks,
    additions: p.additions,
    deletions: p.deletions,
    changedFiles: p.changed_files,
    labels: p.labels,
    milestone: p.milestone,
    linkedIssueIds: (p.linked_issue_numbers as number[]).map((n) =>
      makeEntityId({
        provider: p.kind,
        repoId: p.rid.split(":")[1],
        number: n,
      }),
    ),
    createdAt: p.created_at.toISOString(),
    updatedAt: p.updated_at.toISOString(),
    mergedAt: p.merged_at?.toISOString() ?? null,
    signals: EMPTY_SIGNALS,
    url: p.url,
    repository: {
      id: p.rid,
      fullName: `${p.owner}/${p.rname}`,
      provider: p.kind,
    },
    thread: threadRef(p),
  };
}
const kindOf = (labels: string[]): IssueListItem["kind"] =>
  labels.includes("bug")
    ? "bug"
    : labels.includes("security")
      ? "vulnerability"
      : labels.includes("rfc")
        ? "rfc"
        : labels.includes("adr")
          ? "adr"
          : labels.includes("enhancement") || labels.includes("feature")
            ? "feature"
            : "other";
export function mapIssue(i: ListedRow): IssueListItem {
  return {
    id: i.id,
    repoId: i.rid,
    number: i.number,
    title: i.title,
    author: i.author,
    assignees: i.assignees,
    state: i.state,
    labels: i.labels,
    milestone: i.milestone,
    kind: kindOf(i.labels),
    severity: null,
    linkedPullRequestIds: [],
    createdAt: i.created_at.toISOString(),
    updatedAt: i.updated_at.toISOString(),
    closedAt: i.closed_at?.toISOString() ?? null,
    signals: EMPTY_SIGNALS,
    url: i.url,
    repository: {
      id: i.rid,
      fullName: `${i.owner}/${i.rname}`,
      provider: i.kind,
    },
    thread: threadRef(i),
  };
}

export interface EntityContext {
  entityKind: "pull_request" | "issue";
  item: PullRequestListItem | IssueListItem;
  repo: {
    id: string;
    connectionId: string;
    owner: string;
    name: string;
    primaryDivisionId: string | null;
    watcherDivisionIds: string[];
    kind: ProviderKind;
  };
  number: number;
}
/** A pull request or issue with what is needed to decide who may see it and which repository to call. */
export async function getEntityContext(
  db: Db,
  entityId: string,
): Promise<EntityContext | null> {
  for (const [table, entityKind, mapper] of [
    ["pull_requests", "pull_request", mapPull],
    ["issues", "issue", mapIssue],
  ] as const) {
    const alias = table === "pull_requests" ? "p" : "i";
    const { rows } = await db.query<ListedRow>(
      `select ${alias}.*, r.id as rid, r.owner, r.name as rname, r.connection_id, r.primary_division_id, r.watcher_division_ids, c.kind, ${THREAD_COLUMNS}
         from ${table} ${alias} join repositories r on r.id = ${alias}.repo_id join connections c on c.id = r.connection_id
         ${ENTITY_THREAD_SQL.replace("ID_COLUMN", `${alias}.id`)} where ${alias}.id = $1 and ${alias}.deleted_at is null`,
      [entityId],
    );
    const row = rows[0];
    if (row) {
      return {
        entityKind,
        item: mapper(row),
        number: row.number,
        repo: {
          id: row.rid,
          connectionId: row.connection_id,
          owner: row.owner,
          name: row.rname,
          primaryDivisionId: row.primary_division_id,
          watcherDivisionIds: row.watcher_division_ids,
          kind: row.kind,
        },
      };
    }
  }
  return null;
}

export async function listPulls(db: Db, f: ListFilter) {
  const params: unknown[] = [];
  const { scope, state, scopeParams } = listWhere(
    f,
    "p",
    `('open','draft')`,
    params,
  );
  const cur = decodeCursor(f.cursor);
  const listParams = [...params];
  let cursorSql = "true";
  if (cur) {
    listParams.push(cur[0], cur[1]);
    cursorSql = `(p.updated_at, p.id) < ($${listParams.length - 1}::timestamptz, $${listParams.length})`;
  }
  listParams.push(f.limit + 1);
  const { rows } = await db.query<ListedRow>(
    `select p.*, r.id as rid, r.owner, r.name as rname, c.kind, ${THREAD_COLUMNS} from pull_requests p join repositories r on r.id = p.repo_id join connections c on c.id = r.connection_id
      left join threads t on t.entity_id = p.id where ${scope} and ${state} and ${cursorSql} order by p.updated_at desc, p.id desc limit $${listParams.length}`,
    listParams,
  );
  const counts = await db.query<{ open: number; total: number }>(
    `select count(*) filter (where p.state in ('open','draft'))::int as open, count(*)::int as total from pull_requests p join repositories r on r.id = p.repo_id join connections c on c.id = r.connection_id where ${scope}`,
    params.slice(0, scopeParams),
  );
  const page = rows.slice(0, f.limit);
  const last = page.at(-1);
  const items: PullRequestListItem[] = page.map(mapPull);
  return {
    items,
    nextCursor:
      rows.length > f.limit && last
        ? encodeCursor(last.updated_at.toISOString(), last.id)
        : null,
    counts: counts.rows[0]!,
    providers: await providersIn(db, f.divisionIds),
    lastSyncedAt: await lastSynced(db, f.divisionIds),
  };
}

export async function listIssuesPage(db: Db, f: ListFilter) {
  const params: unknown[] = [];
  const { scope, state, scopeParams } = listWhere(f, "i", `('open')`, params);
  const cur = decodeCursor(f.cursor);
  const listParams = [...params];
  let cursorSql = "true";
  if (cur) {
    listParams.push(cur[0], cur[1]);
    cursorSql = `(i.updated_at, i.id) < ($${listParams.length - 1}::timestamptz, $${listParams.length})`;
  }
  listParams.push(f.limit + 1);
  const { rows } = await db.query<ListedRow>(
    `select i.*, r.id as rid, r.owner, r.name as rname, c.kind, ${THREAD_COLUMNS} from issues i join repositories r on r.id = i.repo_id join connections c on c.id = r.connection_id
      left join threads t on t.entity_id = i.id where ${scope} and ${state} and ${cursorSql} order by i.updated_at desc, i.id desc limit $${listParams.length}`,
    listParams,
  );
  const counts = await db.query<{ open: number; total: number }>(
    `select count(*) filter (where i.state = 'open')::int as open, count(*)::int as total from issues i join repositories r on r.id = i.repo_id join connections c on c.id = r.connection_id where ${scope}`,
    params.slice(0, scopeParams),
  );
  const page = rows.slice(0, f.limit);
  const last = page.at(-1);
  const items: IssueListItem[] = page.map(mapIssue);
  return {
    items,
    nextCursor:
      rows.length > f.limit && last
        ? encodeCursor(last.updated_at.toISOString(), last.id)
        : null,
    counts: counts.rows[0]!,
    providers: await providersIn(db, f.divisionIds),
    lastSyncedAt: await lastSynced(db, f.divisionIds),
  };
}
