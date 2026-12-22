create table if not exists receipts (
  merchant text not null, id text not null, warehouse text not null, document text not null,
  fingerprint text not null, payload jsonb not null, status text not null,
  primary key (merchant, id), unique (merchant, warehouse, document)
);
