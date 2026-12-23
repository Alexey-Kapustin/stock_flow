create table stock_mismatches (
  merchant text not null, warehouse text not null, sku text not null, lot text not null,
  location text not null, state text not null, expected bigint not null, actual bigint not null,
  detected_at timestamptz not null default now(),
  primary key(merchant,warehouse,sku,lot,location,state)
);
alter view reservable rename to undisputed_stock;
create view reservable as select b.* from undisputed_stock b
where not exists (select 1 from stock_mismatches d where d.merchant=b.merchant and d.warehouse=b.warehouse
  and d.sku=b.sku and d.lot=b.lot and d.location=b.location);
