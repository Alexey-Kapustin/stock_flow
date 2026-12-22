create table if not exists commands (
  merchant_id text not null, kind text not null, key text not null, fingerprint text not null,
  response jsonb not null, primary key (merchant_id, kind, key)
);
create table outbox (
  position bigint generated always as identity primary key,
  event_id text not null unique, topic text not null, message_key text not null,
  payload jsonb not null, headers jsonb not null, created_at timestamptz not null default now(),
  published_at timestamptz
);
create index pending_outbox on outbox (position) where published_at is null;
create table inbox (event_id text primary key, received_at timestamptz not null default now());
create table dead_letters (
  id text primary key, raw text not null, headers jsonb not null, error text not null,
  received_at timestamptz not null default now(), replayed_at timestamptz
);
