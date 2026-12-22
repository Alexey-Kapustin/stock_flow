alter table reservations
  add column parent_id text,
  add column plan_id text,
  add column confirmed boolean not null default true,
  add check ((parent_id is null) = (plan_id is null));
create unique index plan_warehouse on reservations (merchant, plan_id, warehouse) where plan_id is not null;
create index by_parent on reservations (merchant, parent_id);
alter table reservations add column pinned boolean not null default false;
create view reservable as
  select b.*, l.expires_at, l.received_at from stock_balances b
  join lots l using (merchant,warehouse,sku,lot)
  where b.state='AVAILABLE' and b.quantity>0 and (l.expires_at is null or l.expires_at>clock_timestamp())
    and not exists (select 1 from stock_disputes d where d.merchant=b.merchant and d.warehouse=b.warehouse
      and d.location=b.location and d.sku=b.sku and d.lot=b.lot and d.resolved_at is null);
