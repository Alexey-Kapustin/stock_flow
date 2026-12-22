create table products (
  merchant text not null, sku text not null, barcode text not null, weight integer not null,
  width integer not null, depth integer not null, height integer not null, primary key (merchant, sku)
);
insert into products
  select merchant, sku, sku, weight, width, depth, height
  from (values ('M-01'),('M-02')) m(merchant)
  cross join (values ('KB-01',800,450,150,40),('MS-01',120,110,60,35),('USB-01',50,100,30,10)) p(sku,weight,width,depth,height);
