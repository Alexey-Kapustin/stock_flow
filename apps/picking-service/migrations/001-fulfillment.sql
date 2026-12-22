create table fulfillment (
  order_id text primary key, merchant text not null, warehouse text not null, task_id text not null unique,
  shipment_id text not null unique, state text not null, source_version integer not null, snapshot jsonb not null
);
create index fulfillment_by_merchant on fulfillment (merchant, state, task_id);
