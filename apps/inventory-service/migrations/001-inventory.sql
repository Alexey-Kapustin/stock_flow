create table lots (
  merchant text not null, warehouse text not null, sku text not null, lot text not null,
  received_at timestamptz not null default clock_timestamp(), expires_at timestamptz,
  primary key (merchant, warehouse, sku, lot)
);
create table stock_balances (
  id bigint generated always as identity primary key,
  merchant text not null, warehouse text not null, sku text not null, lot text not null,
  location text not null, state text not null check (state in ('RECEIVING','QUARANTINE','AVAILABLE','RESERVED','PICKED','PACKED','DISPUTED')),
  quantity integer not null check (quantity >= 0), version integer not null default 1,
  unique (merchant, warehouse, sku, lot, location, state),
  foreign key (merchant, warehouse, sku, lot) references lots
);
create index available_stock on stock_balances (merchant, warehouse, sku, id) where state = 'AVAILABLE' and quantity > 0;
create table stock_movements (
  id bigint generated always as identity primary key, operation_id text not null, kind text not null, merchant text not null,
  warehouse text not null, sku text not null, lot text not null, quantity integer not null check (quantity > 0),
  source text not null, source_state text, destination text not null, destination_state text,
  order_id text, receipt_id text, actor text not null, occurred_at timestamptz not null default clock_timestamp(),
  check (source_state is not null or destination_state is not null)
);
create index movements_by_order on stock_movements (merchant, order_id, id);
create index movements_by_stock on stock_movements (merchant, warehouse, id);
create function immutable_movement() returns trigger language plpgsql as $$
begin raise exception 'stock movements are append-only'; end
$$;
create trigger immutable_movement before update or delete or truncate on stock_movements
  for each statement execute function immutable_movement();

create table receipt_lines (
  merchant text not null, receipt_id text not null, sku text not null, lot text not null,
  remaining integer not null check (remaining >= 0), primary key (merchant, receipt_id, sku, lot)
);
create table reservations (
  reservation_id text primary key, merchant text not null, warehouse text not null, order_id text not null,
  expires_at timestamptz not null, state text not null, version integer not null,
  worker text, tote text, carrier text,
  unique (merchant, order_id)
);
create index active_expirations on reservations (expires_at) where state = 'ACTIVE';
create unique index active_tote on reservations (warehouse, tote)
  where tote is not null and state in ('PICKING', 'EXCEPTION', 'PICKED', 'PACKED', 'CANCELLING');
create table reservation_lines (
  line_id text primary key, reservation_id text not null references reservations,
  sku text not null, lot text not null, location text not null,
  quantity integer not null check (quantity > 0), picked integer not null default 0,
  disputed integer not null default 0, check (picked >= 0 and disputed >= 0 and picked + disputed <= quantity)
);
create index reservation_lines_by_id on reservation_lines (reservation_id, line_id);
create table stock_disputes (
  id text primary key, merchant text not null, warehouse text not null, sku text not null,
  lot text not null, location text not null, quantity integer not null check (quantity > 0),
  order_id text not null, resolved_at timestamptz
);
create index stock_disputes_open on stock_disputes (merchant, warehouse, sku, lot, location) where resolved_at is null;
