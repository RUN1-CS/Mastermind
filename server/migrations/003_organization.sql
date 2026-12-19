-- Up Migration
create table divisions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  slug text not null unique,
  name jsonb not null,
  description jsonb not null default '{"en":"","ja":""}',
  accent text not null,
  icon text not null default 'folder',
  sort_order int not null default 0,
  archived boolean not null default false,
  -- Set for items that ship with the product; used to upgrade unmodified defaults safely.
  default_key text unique,
  default_version int,
  modified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table division_slug_history (
  slug text primary key,
  division_id uuid not null references divisions (id) on delete cascade
);

create table channels (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  -- Null for workspace-wide channels.
  division_id uuid references divisions (id) on delete cascade,
  slug text not null,
  name jsonb not null,
  charter jsonb not null,
  kind text not null default 'standard' check (kind in ('standard', 'announcement', 'system')),
  view_permission text,
  sort_order int not null default 0,
  archived boolean not null default false,
  default_key text unique,
  default_version int,
  modified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index channels_slug_in_division on channels (division_id, slug) where division_id is not null;
create unique index channels_slug_workspace on channels (slug) where division_id is null;

-- Down Migration
drop table channels, division_slug_history, divisions;
