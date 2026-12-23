create table operation_jobs (
  merchant text not null, kind text not null, key text not null, resource text not null,
  request jsonb not null, payload jsonb not null, lease text not null,
  created_at timestamptz not null default now(), next_attempt timestamptz default now(),
  attempts int not null default 0, last_error text,
  primary key (merchant,kind,key), unique (merchant,resource)
);
create index operation_due on operation_jobs(next_attempt) where next_attempt is not null;
create table deferred_events (
  id text primary key, raw text not null, headers jsonb not null, attempts int not null,
  next_attempt timestamptz not null, error text not null
);
create index deferred_due on deferred_events(next_attempt);
