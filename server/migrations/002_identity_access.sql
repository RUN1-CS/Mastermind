-- Up Migration
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text not null,
  locale text check (locale in ('en', 'ja')),
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index users_email_lower on users (lower(email));

create table oidc_providers (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  issuer text not null,
  client_id text not null,
  client_secret_enc text not null default '',
  scopes text not null default 'openid email profile',
  claim_map jsonb not null default '{"email":"email","name":"name","groups":"groups","locale":"locale"}',
  allowed_domains text[] not null default '{}',
  link_by_email boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A person's identity is the pair (issuer, subject), so changing identity provider never merges accounts by accident.
create table identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  provider_id text references oidc_providers (id) on delete set null,
  issuer text not null,
  subject text not null,
  created_at timestamptz not null default now(),
  unique (issuer, subject)
);
create index identities_user on identities (user_id);

-- Short-lived state for a sign-in in progress (PKCE verifier, state, nonce).
create table oidc_flows (
  state text primary key,
  provider_id text not null references oidc_providers (id) on delete cascade,
  code_verifier text not null,
  nonce text not null,
  return_to text not null,
  expires_at timestamptz not null
);

-- The cookie holds a random token; only its hash is stored here.
create table sessions (
  id text primary key,
  user_id uuid not null references users (id) on delete cascade,
  groups text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  user_agent text,
  ip text
);
create index sessions_user on sessions (user_id);

create table roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name jsonb not null,
  builtin boolean not null default false
);

create table role_permissions (
  role_id uuid not null references roles (id) on delete cascade,
  permission text not null,
  primary key (role_id, permission)
);

create table role_assignments (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('user', 'group')),
  subject_id text not null,
  role_id uuid not null references roles (id) on delete cascade,
  scope_type text not null check (scope_type in ('org', 'division', 'repo', 'channel')),
  scope_id text,
  created_at timestamptz not null default now(),
  created_by uuid references users (id) on delete set null,
  check ((scope_type = 'org') = (scope_id is null)),
  unique nulls not distinct (subject_type, subject_id, role_id, scope_type, scope_id)
);
create index role_assignments_subject on role_assignments (subject_type, subject_id);

-- Append-only, hash-chained so tampering is detectable.
create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_label text not null,
  action text not null,
  target_type text,
  target_id text,
  before jsonb,
  after jsonb,
  ip text,
  prev_hash text not null,
  hash text not null
);
create index audit_log_at on audit_log (at desc);

-- Down Migration
drop table audit_log, role_assignments, role_permissions, roles, sessions, oidc_flows, identities, oidc_providers, users;
