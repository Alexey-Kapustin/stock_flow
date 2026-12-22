create table order_report (
  merchant text, id text, status text not null, version int not null, updated timestamptz not null,
  primary key (merchant,id)
);
