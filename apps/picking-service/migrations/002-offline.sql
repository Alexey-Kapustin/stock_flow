create table conflicts (
  merchant text not null, task_id text not null, scan_id text not null, warehouse text not null,
  reason text not null, payload jsonb not null, primary key(merchant,task_id,scan_id)
);
