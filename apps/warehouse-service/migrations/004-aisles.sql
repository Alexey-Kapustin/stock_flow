-- Coordinates and passage lengths are in metres. Only passages define walkable edges.
alter table warehouses add column layout_version integer not null default 1;
create table walk_nodes (
  warehouse text references warehouses, id text, x integer not null, y integer not null,
  primary key (warehouse,id), unique (warehouse,x,y)
);
create table passages (
  warehouse text, id text, source text not null, target text not null, distance integer not null check (distance>0),
  one_way boolean not null default false, blocked boolean not null default false,
  primary key (warehouse,id), foreign key (warehouse,source) references walk_nodes,
  foreign key (warehouse,target) references walk_nodes, check (source<>target)
);
alter table locations
  add column access_node text, add column aisle integer, add column rack integer,
  add column tier integer, add column bay integer,
  add column width_mm integer, add column depth_mm integer, add column height_mm integer,
  add foreign key (warehouse,access_node) references walk_nodes;

-- Two rack faces per aisle, four levels per face. Cross-aisles are at the two ends.
create temporary table floor_plans on commit drop as
select id as warehouse, case id when 'WH-MSK-01' then 12 when 'WH-TUL-01' then 10 else 8 end as bays
from warehouses;
create temporary table grid on commit drop as
select warehouse,bays,a as aisle,b as bay,4*a as x,2*b as y,
  lpad(a::text,2,'0') as row_no,lpad(b::text,2,'0') as bay_no,
  'N-'||lpad(a::text,2,'0')||'-'||lpad(b::text,2,'0') as node
from floor_plans cross join generate_series(1,12) a cross join lateral generate_series(0,bays+1) b;

insert into walk_nodes select warehouse,node,x,y from grid;
insert into walk_nodes
select warehouse,p.* from floor_plans cross join (values ('START',0,0),('DOCK-2',4,-2),('DOCK-1',48,-2)) p;
insert into passages (warehouse,id,source,target,distance,one_way)
select g.warehouse,'V-'||g.row_no||'-'||g.bay_no,
  case when g.aisle in (4,10) then n.node else g.node end,
  case when g.aisle in (4,10) then g.node else n.node end,
  2,g.aisle in (3,4,9,10)
from grid g join grid n on n.warehouse=g.warehouse and n.aisle=g.aisle and n.bay=g.bay+1;
insert into passages (warehouse,id,source,target,distance)
select g.warehouse,(case when g.bay=0 then 'FRONT-' else 'REAR-' end)||g.row_no,g.node,n.node,4
from grid g join grid n on n.warehouse=g.warehouse and n.aisle=g.aisle+1 and n.bay=g.bay
where g.bay in (0,g.bays+1);
insert into passages (warehouse,id,source,target,distance)
select warehouse,p.* from floor_plans cross join (values
  ('ENTRY','START','N-01-00',4),('PACK-2','N-01-00','DOCK-2',2),('PACK-1','N-12-00','DOCK-1',2)
) p;

update locations set x=4,y=-2,access_node='DOCK-2' where id='DOCK-2';
insert into locations (warehouse,zone,id,kind,max_weight,max_volume,x,y,access_node)
select warehouse,'DOCK','DOCK-1','SHIPPING',250000,2000000000,48,-2,'DOCK-1' from floor_plans;

-- Storage dimensions in mm, capacity in g and mm³. Keep existing limits and block flags on upgrade.
with slots as (
  select g.*,case when aisle<=6 then 'B' else 'A' end as zone,
    2*((aisle-1)%6)+side as rack,tier
  from grid g cross join generate_series(1,2) side cross join generate_series(1,4) tier
  where bay between 1 and bays
)
insert into locations (warehouse,zone,id,kind,max_weight,max_volume,x,y,access_node,aisle,rack,tier,bay,
  width_mm,depth_mm,height_mm)
select warehouse,zone,zone||'-'||lpad(rack::text,2,'0')||'-0'||tier||'-'||bay_no,'STORAGE',
  case when tier=1 then 200000 when tier=2 then 100000 else 50000 end,
  case when tier<=2 then 480000000 when tier=3 then 144000000 else 24000000 end,x,y,node,aisle,rack,tier,bay,
  case when tier<=2 then 1000 when tier=3 then 600 else 400 end,
  case when tier<=2 then 800 when tier=3 then 600 else 300 end,
  case when tier<=2 then 600 when tier=3 then 400 else 200 end
from slots
on conflict (warehouse,id) do update set x=excluded.x,y=excluded.y,access_node=excluded.access_node,
  aisle=excluded.aisle,rack=excluded.rack,tier=excluded.tier,bay=excluded.bay,
  width_mm=2000,depth_mm=1000,height_mm=1000;
