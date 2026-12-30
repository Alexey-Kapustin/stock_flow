alter table reservations add column last_location text, add column station text;

update reservations r set last_location=(
  select source from stock_movements m
  where m.merchant=r.merchant and m.order_id=r.order_id and m.kind in ('PICK','SHORTAGE')
  order by m.id desc limit 1
) where state in ('PICKING','PICKED','EXCEPTION');
update reservations set station='DOCK-2' where state='PACKED';
