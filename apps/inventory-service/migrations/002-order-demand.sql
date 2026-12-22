create table order_demand (
  reservation_id text not null references reservations, sku text not null,
  quantity integer not null check (quantity > 0), primary key (reservation_id, sku)
);
insert into order_demand
select r.reservation_id, m.sku, sum(m.quantity)::integer
from reservations r join stock_movements m on (m.merchant, m.order_id) = (r.merchant, r.order_id)
where m.kind = 'RESERVE' and m.operation_id = (
  select original.operation_id from stock_movements original
  where original.merchant = r.merchant and original.order_id = r.order_id and original.kind = 'RESERVE'
  order by original.id limit 1
)
group by r.reservation_id, m.sku;
