alter table reserve_jobs add column lease text, add column last_error text;
alter table orders add column check_after timestamptz not null default now()+interval '2 minutes';
create index orders_due on orders(check_after) where status not in ('REJECTED','CANCELLED','EXPIRED','MANUAL_REVIEW');
