insert into warehouses values ('WH-TUL-01','Тула'), ('WH-KLG-01','Калуга');

insert into zones
select w.id, z.id from warehouses w cross join zones z
where w.id in ('WH-TUL-01','WH-KLG-01') and z.warehouse = 'WH-MSK-01';

insert into locations
select w.id, l.zone, l.id, l.kind, l.max_weight, l.max_volume, l.x, l.y, l.blocked
from warehouses w cross join locations l
where w.id in ('WH-TUL-01','WH-KLG-01') and l.warehouse = 'WH-MSK-01';

create table shipping_rates (
  warehouse text primary key references warehouses,
  cost integer not null check (cost >= 0),
  dispatch_minutes integer not null check (dispatch_minutes >= 0),
  distance_km integer not null check (distance_km >= 0)
);
insert into shipping_rates values
  ('WH-MSK-01',250,30,20), ('WH-TUL-01',400,120,180), ('WH-KLG-01',200,60,150);
