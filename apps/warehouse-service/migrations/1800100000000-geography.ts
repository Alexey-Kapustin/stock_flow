import type { MigrationInterface, QueryRunner } from "typeorm";

export class WarehouseGeography1800100000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      alter table warehouses add column city_id text,
        add column latitude double precision check(latitude between -90 and 90),
        add column longitude double precision check(longitude between -180 and 180);
      update warehouses w set city_id=g.city_id, latitude=g.lat, longitude=g.lon
      from (values ('WH-MSK-01','MSK',55.661,37.740), ('WH-TUL-01','TUL',54.240,37.612),
                   ('WH-KLG-01','KLG',54.564,36.207)) as g(warehouse,city_id,lat,lon)
      where w.id=g.warehouse;
      alter table warehouses alter column city_id set not null, alter column latitude set not null,
        alter column longitude set not null;
    `);
  }
  async down(runner: QueryRunner) {
    await runner.query("alter table warehouses drop column city_id, drop column latitude, drop column longitude");
  }
}
