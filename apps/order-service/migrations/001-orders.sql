create table orders (
  id text primary key, merchant text not null, external_id text not null, warehouse text not null,
  fingerprint text not null, status text not null, reason text, ship_by timestamptz,
  created_at timestamptz not null default clock_timestamp(), projection_version integer not null default 0,
  shipment_id text, carrier text, unique (merchant, external_id)
);
create table order_lines (
  order_id text not null references orders, sku text not null, quantity integer not null check (quantity > 0),
  primary key (order_id, sku)
);
create table reserve_jobs (
  order_id text primary key references orders, payload jsonb not null, headers jsonb not null,
  next_attempt timestamptz not null default now(), attempts integer not null default 0
);
create index reserve_job_schedule on reserve_jobs (next_attempt, order_id);
