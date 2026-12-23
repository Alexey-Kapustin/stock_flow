-- A durable projection of the append-only journal. NULL pending_since means checked.
create table stock_checks (
  id bigint generated always as identity primary key,
  merchant text not null, warehouse text not null, sku text not null, lot text not null,
  location text not null, state text not null, expected bigint not null default 0,
  pending_since timestamptz default clock_timestamp(),
  unique (merchant, warehouse, sku, lot, location, state)
);
create index pending_stock_checks on stock_checks (pending_since, id) where pending_since is not null;

-- Lock in the same order as a stock write. No movement can fall between seeding and trigger installation.
lock table stock_balances, stock_movements in share row exclusive mode;
insert into stock_checks (merchant, warehouse, sku, lot, location, state, expected)
select merchant, warehouse, sku, lot, location, state, sum(delta)
from (
  select merchant, warehouse, sku, lot, source as location, source_state as state, -quantity as delta
    from stock_movements where source_state is not null
  union all
  select merchant, warehouse, sku, lot, destination, destination_state, quantity
    from stock_movements where destination_state is not null
  union all
  select merchant, warehouse, sku, lot, location, state, 0 from stock_balances
  union all
  select merchant, warehouse, sku, lot, location, state, 0 from stock_mismatches
) changes group by merchant, warehouse, sku, lot, location, state;

create function project_movement() returns trigger language plpgsql as $$
begin
  insert into stock_checks (merchant, warehouse, sku, lot, location, state, expected)
  select new.merchant, new.warehouse, new.sku, new.lot, location, state, sum(delta)
  from (values (new.source, new.source_state, -new.quantity),
               (new.destination, new.destination_state, new.quantity)) as change(location, state, delta)
  where state is not null group by location, state
  on conflict (merchant, warehouse, sku, lot, location, state) do update
    set expected = stock_checks.expected + excluded.expected,
        pending_since = coalesce(stock_checks.pending_since, excluded.pending_since);
  return null;
end
$$;
create trigger project_movement after insert on stock_movements
  for each row execute function project_movement();

-- Independent balance corrections (including a changed key) must also trigger a check.
create function queue_balance_check() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and
      (old.merchant, old.warehouse, old.sku, old.lot, old.location, old.state) is distinct from
      (new.merchant, new.warehouse, new.sku, new.lot, new.location, new.state)) then
    insert into stock_checks (merchant, warehouse, sku, lot, location, state)
    values (old.merchant, old.warehouse, old.sku, old.lot, old.location, old.state)
    on conflict (merchant, warehouse, sku, lot, location, state) do update
      set pending_since = excluded.pending_since where stock_checks.pending_since is null;
  end if;
  if tg_op <> 'DELETE' then
    insert into stock_checks (merchant, warehouse, sku, lot, location, state)
    values (new.merchant, new.warehouse, new.sku, new.lot, new.location, new.state)
    on conflict (merchant, warehouse, sku, lot, location, state) do update
      set pending_since = excluded.pending_since where stock_checks.pending_since is null;
  end if;
  return null;
end
$$;
create trigger queue_balance_check after insert or update or delete on stock_balances
  for each row execute function queue_balance_check();
