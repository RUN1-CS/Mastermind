-- Up Migration
-- A thread is either anchored to one pull request or issue (exactly one thread per item) or a free-form topic.
create table threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('entity', 'topic')),
  entity_id text unique,
  entity_kind text check (entity_kind in ('pull_request', 'issue')),
  repo_id text references repositories (id) on delete set null,
  title text not null,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  check ((kind = 'entity') = (entity_id is not null))
);

-- Sharing puts a *reference* to the same thread into another channel. It is never copied.
create table thread_channels (
  thread_id uuid not null references threads (id) on delete cascade,
  channel_id uuid not null references channels (id) on delete cascade,
  shared_by uuid references users (id) on delete set null,
  shared_at timestamptz not null default now(),
  primary key (thread_id, channel_id)
);
create index thread_channels_channel on thread_channels (channel_id);

-- A message is either a channel post (channel_id) or a thread reply (thread_id), never both.
create table messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid references channels (id) on delete cascade,
  thread_id uuid references threads (id) on delete cascade,
  author_id uuid references users (id) on delete set null,
  kind text not null default 'user' check (kind in ('user', 'system')),
  body text not null default '',
  system jsonb,
  mark text check (mark in ('resolution', 'decision')),
  marked_by uuid references users (id) on delete set null,
  marked_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (channel_id is not null or thread_id is not null),
  check (channel_id is null or thread_id is null),
  check (kind = 'system' or char_length(body) between 1 and 20000)
);
create index messages_channel on messages (channel_id, created_at desc) where channel_id is not null;
create index messages_thread on messages (thread_id, created_at) where thread_id is not null;

-- Decisions are permanent: the message cannot be removed or changed once recorded.
create table decisions (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads (id) on delete cascade,
  message_id uuid not null unique references messages (id) on delete restrict,
  decided_by uuid references users (id) on delete set null,
  decided_at timestamptz not null default now(),
  summary text not null
);

-- Escalation is never vague: it needs a reason, an owner and a next action.
create table escalations (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads (id) on delete cascade,
  reason text not null check (char_length(reason) > 0),
  owner_id uuid references users (id) on delete set null,
  owner_label text not null,
  next_action text not null check (char_length(next_action) > 0),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Down Migration
drop table escalations, decisions, messages, thread_channels, threads;
