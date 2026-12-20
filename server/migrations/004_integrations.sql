-- Up Migration
create table connections (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('github', 'gitea')),
  name text not null,
  base_url text not null,
  orgs text[] not null default '{}',
  enabled boolean not null default true,
  token_enc text not null,
  write_token_enc text,
  token_identity text,
  server_version text,
  capabilities jsonb,
  probe_notes text[] not null default '{}',
  status text not null default 'probing',
  last_error text,
  last_success_at timestamptz,
  paused_until timestamptz,
  rate_limit_remaining int,
  repos_discovered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Repositories are discovered automatically but only synced once an admin assigns a division (or enables sync).
create table repositories (
  id text primary key,
  connection_id uuid not null references connections (id) on delete cascade,
  external_id text not null,
  owner text not null,
  name text not null,
  default_branch text not null default 'main',
  visibility text not null check (visibility in ('public', 'internal', 'private')),
  archived boolean not null default false,
  url text not null,
  primary_division_id uuid references divisions (id) on delete set null,
  watcher_division_ids uuid[] not null default '{}',
  sync_enabled boolean not null default false,
  gone boolean not null default false,
  next_sync_at timestamptz,
  sync_locked_until timestamptz,
  sync_attempts int not null default 0,
  pr_cursor timestamptz,
  issue_cursor timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (connection_id, external_id)
);
create index repositories_due on repositories (next_sync_at) where sync_enabled and not gone;
create index repositories_division on repositories (primary_division_id);

create table pull_requests (
  id text primary key,
  repo_id text not null references repositories (id) on delete cascade,
  number int not null,
  title text not null,
  author jsonb not null,
  state text not null check (state in ('draft', 'open', 'merged', 'closed')),
  labels text[] not null default '{}',
  milestone text,
  reviewers jsonb not null default '[]',
  checks jsonb not null default '{"total":0,"passing":0,"failing":0,"pending":0}',
  checks_source text,
  additions int not null default 0,
  deletions int not null default 0,
  changed_files int not null default 0,
  linked_issue_numbers int[] not null default '{}',
  head_sha text,
  url text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  merged_at timestamptz,
  closed_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (repo_id, number)
);
create index pull_requests_listing on pull_requests (updated_at desc, id desc);
create index pull_requests_repo_state on pull_requests (repo_id, state);
create index pull_requests_title_trgm on pull_requests using gin (title gin_trgm_ops);

create table issues (
  id text primary key,
  repo_id text not null references repositories (id) on delete cascade,
  number int not null,
  title text not null,
  author jsonb not null,
  assignees jsonb not null default '[]',
  state text not null check (state in ('open', 'closed')),
  labels text[] not null default '{}',
  milestone text,
  url text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  closed_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (repo_id, number)
);
create index issues_listing on issues (updated_at desc, id desc);
create index issues_repo_state on issues (repo_id, state);
create index issues_title_trgm on issues using gin (title gin_trgm_ops);

-- Down Migration
drop table issues, pull_requests, repositories, connections;
