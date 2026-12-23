import type {
  Audience,
  Feed,
  FeedItem,
  Mark,
  Message,
  Thread,
} from "@mastermind/contracts";
import type { Db } from "./pool.ts";

type MessageRow = {
  id: string;
  thread_id: string | null;
  channel_id: string | null;
  author_id: string | null;
  author_name: string | null;
  kind: "user" | "system";
  body: string;
  system: { event: string; params: Record<string, string> } | null;
  mark: Mark | null;
  marked_by_name: string | null;
  created_at: Date;
  deleted_at: Date | null;
};

const MESSAGE_SELECT = `select m.id, m.thread_id, m.channel_id, m.author_id, u.display_name as author_name, m.kind, m.body, m.system, m.mark, mu.display_name as marked_by_name, m.created_at, m.deleted_at
  from messages m left join users u on u.id = m.author_id left join users mu on mu.id = m.marked_by`;

function toMessage(r: MessageRow): Message {
  return {
    id: r.id,
    threadId: r.thread_id,
    channelId: r.channel_id,
    kind: r.kind,
    system: r.system,
    mark: r.mark,
    markedBy: r.marked_by_name,
    author:
      r.kind === "system"
        ? null
        : { id: r.author_id, displayName: r.author_name ?? "—" },
    // A removed message keeps its place (and any mark) but loses its text.
    body: r.deleted_at ? "" : r.body,
    createdAt: r.created_at.toISOString(),
    deleted: r.deleted_at !== null,
  };
}

export async function createMessage(
  db: Db,
  m: {
    channelId?: string;
    threadId?: string;
    authorId: string | null;
    body?: string;
    kind?: "user" | "system";
    system?: Message["system"];
  },
): Promise<Message> {
  const { rows } = await db.query<{ id: string }>(
    `insert into messages (channel_id, thread_id, author_id, kind, body, system) values ($1,$2,$3,$4,$5,$6) returning id`,
    [
      m.channelId ?? null,
      m.threadId ?? null,
      m.authorId,
      m.kind ?? "user",
      m.body ?? "",
      m.system ? JSON.stringify(m.system) : null,
    ],
  );
  if (m.threadId)
    await db.query(
      "update threads set last_activity_at = now() where id = $1",
      [m.threadId],
    );
  return (await getMessage(db, rows[0]!.id))!;
}

export async function getMessage(db: Db, id: string): Promise<Message | null> {
  const { rows } = await db.query<MessageRow>(
    `${MESSAGE_SELECT} where m.id = $1`,
    [id],
  );
  return rows[0] ? toMessage(rows[0]) : null;
}
export async function getMessageRow(db: Db, id: string) {
  const { rows } = await db.query<{
    id: string;
    author_id: string | null;
    mark: Mark | null;
    thread_id: string | null;
    channel_id: string | null;
    deleted_at: Date | null;
    kind: string;
  }>(
    "select id, author_id, mark, thread_id, channel_id, deleted_at, kind from messages where id = $1",
    [id],
  );
  return rows[0] ?? null;
}
export async function softDeleteMessage(db: Db, id: string) {
  await db.query(
    "update messages set deleted_at = now() where id = $1 and mark is null",
    [id],
  );
}

/** Marks a reply once. A decision is also written to its own permanent table. */
export async function markMessage(
  db: Db,
  id: string,
  mark: Mark,
  userId: string,
  summary: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    "update messages set mark = $2, marked_by = $3, marked_at = now() where id = $1 and mark is null and deleted_at is null",
    [id, mark, userId],
  );
  if (!rowCount) return false;
  if (mark === "decision") {
    const row = (
      await db.query<{ thread_id: string }>(
        "select thread_id from messages where id = $1",
        [id],
      )
    ).rows[0]!;
    await db.query(
      "insert into decisions (thread_id, message_id, decided_by, summary) values ($1,$2,$3,$4)",
      [row.thread_id, id, userId, summary.slice(0, 500)],
    );
  }
  return true;
}

type ThreadRow = {
  id: string;
  kind: "entity" | "topic";
  title: string;
  entity_id: string | null;
  entity_kind: "pull_request" | "issue" | null;
  created_at: Date;
  last_activity_at: Date;
  channel_ids: string[];
  message_count: number;
  decision_count: number;
  resolved: boolean;
  repo_id: string | null;
};
const THREAD_SELECT = `select t.id, t.kind, t.title, t.entity_id, t.entity_kind, t.repo_id, t.created_at, t.last_activity_at,
  coalesce((select array_agg(tc.channel_id) from thread_channels tc where tc.thread_id = t.id), '{}') as channel_ids,
  (select count(*)::int from messages m where m.thread_id = t.id and m.kind = 'user' and m.deleted_at is null) as message_count,
  (select count(*)::int from decisions d where d.thread_id = t.id) as decision_count,
  exists (select 1 from messages m where m.thread_id = t.id and m.mark = 'resolution') as resolved
  from threads t`;
const toThread = (r: ThreadRow): Thread => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  entityId: r.entity_id,
  entityKind: r.entity_kind,
  channelIds: r.channel_ids,
  messageCount: r.message_count,
  decisionCount: r.decision_count,
  resolved: r.resolved,
  lastActivityAt: r.last_activity_at.toISOString(),
  createdAt: r.created_at.toISOString(),
});

export async function getThread(db: Db, id: string): Promise<Thread | null> {
  const { rows } = await db.query<ThreadRow>(
    `${THREAD_SELECT} where t.id = $1`,
    [id],
  );
  return rows[0] ? toThread(rows[0]) : null;
}
export async function getThreadByEntity(
  db: Db,
  entityId: string,
): Promise<Thread | null> {
  const { rows } = await db.query<ThreadRow>(
    `${THREAD_SELECT} where t.entity_id = $1`,
    [entityId],
  );
  return rows[0] ? toThread(rows[0]) : null;
}

/** One thread per pull request or issue, even if two people press "discuss" at the same moment. */
export async function ensureEntityThread(
  db: Db,
  e: {
    entityId: string;
    entityKind: "pull_request" | "issue";
    repoId: string;
    title: string;
  },
  userId: string,
): Promise<Thread> {
  await db.query(
    `insert into threads (kind, entity_id, entity_kind, repo_id, title, created_by) values ('entity', $1, $2, $3, $4, $5) on conflict (entity_id) do nothing`,
    [e.entityId, e.entityKind, e.repoId, e.title, userId],
  );
  return (await getThreadByEntity(db, e.entityId))!;
}
export async function createTopicThread(
  db: Db,
  title: string,
  channelId: string,
  userId: string,
): Promise<Thread> {
  const { rows } = await db.query<{ id: string }>(
    `insert into threads (kind, title, created_by) values ('topic', $1, $2) returning id`,
    [title, userId],
  );
  await db.query(
    "insert into thread_channels (thread_id, channel_id, shared_by) values ($1,$2,$3)",
    [rows[0]!.id, channelId, userId],
  );
  return (await getThread(db, rows[0]!.id))!;
}
export async function shareThread(
  db: Db,
  threadId: string,
  channelId: string,
  userId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    "insert into thread_channels (thread_id, channel_id, shared_by) values ($1,$2,$3) on conflict do nothing",
    [threadId, channelId, userId],
  );
  if (rowCount)
    await db.query(
      "update threads set last_activity_at = now() where id = $1",
      [threadId],
    );
  return (rowCount ?? 0) > 0;
}
export async function threadMessages(
  db: Db,
  threadId: string,
  limit = 200,
): Promise<Message[]> {
  const { rows } = await db.query<MessageRow>(
    `${MESSAGE_SELECT} where m.thread_id = $1 order by m.created_at asc, m.id asc limit $2`,
    [threadId, limit],
  );
  return rows.map(toMessage);
}

/** What is in a channel, newest first: its own posts and the threads shared into it. */
export async function channelFeed(
  db: Db,
  channelId: string,
  before: string | null,
  limit: number,
): Promise<
  Pick<Feed, "nextBefore"> & {
    items: Array<{ at: string; message?: Message; thread?: Thread }>;
  }
> {
  const cutoff = before ?? "9999-12-31T00:00:00Z";
  const messages = await db.query<MessageRow>(
    `${MESSAGE_SELECT} where m.channel_id = $1 and m.created_at < $2 order by m.created_at desc limit $3`,
    [channelId, cutoff, limit + 1],
  );
  const threads = await db.query<ThreadRow>(
    `${THREAD_SELECT} where t.id in (select thread_id from thread_channels where channel_id = $1) and t.last_activity_at < $2 order by t.last_activity_at desc limit $3`,
    [channelId, cutoff, limit + 1],
  );
  const merged = [
    ...messages.rows.map((r) => ({
      at: r.created_at.toISOString(),
      message: toMessage(r),
    })),
    ...threads.rows.map((r) => ({
      at: r.last_activity_at.toISOString(),
      thread: toThread(r),
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const page = merged.slice(0, limit);
  return {
    items: page,
    nextBefore: merged.length > limit ? (page.at(-1)?.at ?? null) : null,
  };
}

export async function threadChannels(db: Db, threadId: string) {
  const { rows } = await db.query<{
    id: string;
    division_id: string | null;
    view_permission: string | null;
  }>(
    "select c.id, c.division_id, c.view_permission from thread_channels tc join channels c on c.id = tc.channel_id where tc.thread_id = $1",
    [threadId],
  );
  return rows;
}

export async function recordEscalation(
  db: Db,
  e: {
    threadId: string;
    reason: string;
    ownerId: string;
    ownerLabel: string;
    nextAction: string;
    createdBy: string;
  },
) {
  await db.query(
    "insert into escalations (thread_id, reason, owner_id, owner_label, next_action, created_by) values ($1,$2,$3,$4,$5,$6)",
    [e.threadId, e.reason, e.ownerId, e.ownerLabel, e.nextAction, e.createdBy],
  );
}

/** Used by the sync: write a status line into an item's thread, once. Does nothing when nobody started a thread. */
export async function postEntityEvent(
  db: Db,
  entityId: string,
  event: string,
  params: Record<string, string>,
): Promise<{ threadId: string } | null> {
  const thread = (
    await db.query<{ id: string }>(
      "select id from threads where entity_id = $1",
      [entityId],
    )
  ).rows[0];
  if (!thread) return null;
  const same = await db.query(
    `select 1 from messages where thread_id = $1 and kind = 'system' and system->>'event' = $2 and system->'params' = $3::jsonb and created_at > now() - interval '1 hour'`,
    [thread.id, event, JSON.stringify(params)],
  );
  if (same.rowCount) return null;
  await createMessage(db, {
    threadId: thread.id,
    authorId: null,
    kind: "system",
    system: { event, params },
  });
  return { threadId: thread.id };
}
export type { Audience, FeedItem };

/** Everyone who may see a thread: people who can see its item's divisions, plus those who can see a channel it is shared into. */
export async function threadAudience(
  db: Db,
  threadId: string,
): Promise<Audience> {
  const audience: Audience = [];
  const entity = (
    await db.query<{
      primary_division_id: string | null;
      watcher_division_ids: string[];
    }>(
      `select r.primary_division_id, r.watcher_division_ids from threads t join repositories r on r.id = t.repo_id where t.id = $1`,
      [threadId],
    )
  ).rows[0];
  if (entity)
    for (const divisionId of [
      entity.primary_division_id,
      ...entity.watcher_division_ids,
    ])
      if (divisionId)
        audience.push({ divisionId, permission: "division.view" });
  for (const c of await threadChannels(db, threadId))
    audience.push(channelAudience(c));
  return audience;
}
export function channelAudience(c: {
  division_id: string | null;
  view_permission: string | null;
}): Audience[number] {
  return c.view_permission
    ? { divisionId: c.division_id, permission: c.view_permission as never }
    : c.division_id
      ? { divisionId: c.division_id, permission: "division.view" }
      : { divisionId: null, permission: null };
}
