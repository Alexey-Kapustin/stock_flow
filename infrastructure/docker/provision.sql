select format('create role %I login password %L', r, r || '-local')
from unnest(array['catalog','receiving','packing','shipping','returns','billing','analytics','customers','logistics','keycloak']) r
where not exists(select from pg_roles where rolname=r) \gexec
select format('create schema if not exists %I authorization %I',r,r)
from unnest(array['catalog','receiving','packing','shipping','returns','billing','analytics','customers','logistics','keycloak']) r \gexec

-- One-time copy when upgrading a pre-split local database.
do $$
begin
  if to_regclass('warehouse.receipts') is not null and to_regclass('receiving.receipts') is null then
    create table receiving.receipts (like warehouse.receipts including all);
    insert into receiving.receipts select * from warehouse.receipts;
    alter table receiving.receipts owner to receiving;
    create table receiving.commands (like warehouse.commands including all);
    insert into receiving.commands select * from warehouse.commands where kind in ('receipt','putaway');
    alter table receiving.commands owner to receiving;
  end if;
end $$;

-- Keep the durable workflow journal private to the billing role.
CREATE SCHEMA IF NOT EXISTS billing_workflows AUTHORIZATION billing;
