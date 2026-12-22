insert into products
  select merchant, sku, sku, 100, 100, 50, 20
  from (values ('M-01'),('M-02')) m(merchant)
  cross join (values ('DEMO-A'),('DEMO-B')) p(sku);
