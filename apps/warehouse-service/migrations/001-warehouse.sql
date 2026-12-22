create table warehouses (id text primary key, name text not null);
create table zones (warehouse text references warehouses, id text, primary key (warehouse, id));
create table locations (
  warehouse text not null, zone text not null, id text not null, kind text not null,
  max_weight integer not null, max_volume integer not null, x integer not null, y integer not null,
  blocked boolean not null default false, primary key (warehouse, id), foreign key (warehouse, zone) references zones
);
create table products (
  merchant text not null, sku text not null, barcode text not null, weight integer not null,
  width integer not null, depth integer not null, height integer not null, primary key (merchant, sku)
);
create table receipts (
  merchant text not null, id text not null, warehouse text not null references warehouses, document text not null,
  fingerprint text not null, payload jsonb not null, status text not null,
  primary key (merchant, id), unique (merchant, warehouse, document)
);
insert into warehouses values ('WH-MSK-01', 'Москва');
insert into zones values ('WH-MSK-01', 'A'), ('WH-MSK-01', 'B'), ('WH-MSK-01', 'Q'), ('WH-MSK-01', 'DOCK');
insert into locations values
  ('WH-MSK-01','A','A-12-04-03','STORAGE',250000,2000000000,12,4,false),
  ('WH-MSK-01','B','B-01-01-01','STORAGE',200000,1500000000,1,1,false),
  ('WH-MSK-01','B','B-01-01-02','STORAGE',200000,1500000000,1,2,true),
  ('WH-MSK-01','Q','Q-01','QUARANTINE',250000,2000000000,0,1,false),
  ('WH-MSK-01','DOCK','DOCK-2','SHIPPING',250000,2000000000,2,0,false),
  ('WH-MSK-01','DOCK','RECEIVING','RECEIVING',250000,2000000000,0,0,false);
insert into products
  select merchant, sku, sku, weight, width, depth, height
  from (values ('M-01'),('M-02')) m(merchant)
  cross join (values ('KB-01',800,450,150,40),('MS-01',120,110,60,35),('USB-01',50,100,30,10)) p(sku,weight,width,depth,height);
