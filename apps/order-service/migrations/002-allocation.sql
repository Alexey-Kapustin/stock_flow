alter table orders alter column warehouse drop not null;
alter table orders add column allocation jsonb;
alter table reserve_jobs add column progress jsonb;
create table allocation_attempts (
  plan_id text primary key, order_id text not null references orders,
  attempt integer not null, plan jsonb not null, outcome text not null,
  unique (order_id, attempt)
);
alter table orders add column request jsonb;
