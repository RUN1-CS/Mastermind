-- Up Migration
create extension if not exists pg_trgm;

-- Workspace-wide settings (organization time zone, default locale, theme tokens, ...).
create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- Down Migration
drop table settings;
