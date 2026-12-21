-- Up Migration
alter table connections
  add column webhook_secret_enc text,
  add column last_webhook_at timestamptz;

alter table repositories
  -- A webhook arrived while the repository was syncing: go round again straight away.
  add column resync_requested boolean not null default false,
  add column last_full_sync_at timestamptz;

-- Items that vanish upstream (deleted or transferred) are hidden, not destroyed.
alter table pull_requests add column deleted_at timestamptz;
alter table issues add column deleted_at timestamptz;

-- Every webhook delivery is recorded once. The delivery id makes redelivery harmless.
create table webhook_deliveries (
  connection_id uuid not null references connections (id) on delete cascade,
  delivery_id text not null,
  event text not null,
  received_at timestamptz not null default now(),
  repo_external_id text,
  outcome text not null,
  primary key (connection_id, delivery_id)
);
create index webhook_deliveries_received on webhook_deliveries (received_at);

-- Down Migration
drop table webhook_deliveries;
alter table issues drop column deleted_at;
alter table pull_requests drop column deleted_at;
alter table repositories drop column last_full_sync_at, drop column resync_requested;
alter table connections drop column last_webhook_at, drop column webhook_secret_enc;
