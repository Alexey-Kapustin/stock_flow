create table invoice_lines (
  merchant text not null, invoice text not null, operation text not null, kind text not null,
  quantity int not null, tariff text not null, rate int not null, amount bigint not null, source text not null,
  primary key (merchant,operation)
);
create table closed_invoices (merchant text, invoice text, snapshot jsonb not null, primary key(merchant,invoice));
