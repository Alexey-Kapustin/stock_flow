import type { MigrationInterface, QueryRunner } from "typeorm";

export class DeliveryNetwork1800100000100 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      create table cities (
        id text primary key, name text not null unique, region text not null,
        latitude double precision not null check(latitude between -90 and 90),
        longitude double precision not null check(longitude between -180 and 180),
        time_zone text not null default 'Europe/Moscow'
      );
      insert into cities (id,name,region,latitude,longitude) values
        ('MSK','Москва','Москва',55.752,37.618), ('TUL','Тула','Тульская область',54.193,37.617),
        ('KLG','Калуга','Калужская область',54.514,36.262),
        ('SPB','Санкт-Петербург','Санкт-Петербург',59.939,30.315),
        ('NNV','Нижний Новгород','Нижегородская область',56.326,44.006);
      create table pickup_points (
        id text primary key, city_id text not null references cities, kind text not null check(kind in ('PICKUP_POINT','LOCKER')),
        address text not null, active boolean not null default true,
        latitude double precision not null check(latitude between -90 and 90),
        longitude double precision not null check(longitude between -180 and 180),
        max_weight integer not null check(max_weight>0), width integer not null check(width>0),
        depth integer not null check(depth>0), height integer not null check(height>0)
      );
      insert into pickup_points (id,city_id,kind,address,latitude,longitude,max_weight,width,depth,height) values
        ('PVZ-042','MSK','PICKUP_POINT','ул. Лесная, 14',55.780,37.590,20000,600,400,400),
        ('LKR-MSK-01','MSK','LOCKER','ул. Тверская, 7',55.758,37.612,5000,400,300,200),
        ('PVZ-TUL-01','TUL','PICKUP_POINT','пр. Ленина, 18',54.190,37.616,20000,600,400,400),
        ('LKR-TUL-01','TUL','LOCKER','ул. Советская, 11',54.196,37.607,5000,400,300,200),
        ('PVZ-KLG-01','KLG','PICKUP_POINT','ул. Кирова, 6',54.512,36.248,20000,600,400,400),
        ('LKR-KLG-01','KLG','LOCKER','ул. Ленина, 20',54.523,36.270,5000,400,300,200),
        ('PVZ-SPB-01','SPB','PICKUP_POINT','Невский пр., 22',59.936,30.323,20000,600,400,400),
        ('LKR-SPB-01','SPB','LOCKER','Литейный пр., 36',59.939,30.349,5000,400,300,200),
        ('PVZ-NNV-01','NNV','PICKUP_POINT','ул. Большая Покровская, 2',56.326,44.003,20000,600,400,400),
        ('LKR-NNV-01','NNV','LOCKER','ул. Варварская, 8',56.323,44.015,5000,400,300,200);
      create table lanes (
        origin text references cities, destination text references cities,
        distance_km integer not null check(distance_km>0), travel_minutes integer not null check(travel_minutes>0),
        primary key(origin,destination)
      );
      insert into lanes values
        ('MSK','MSK',20,60), ('MSK','TUL',185,230), ('MSK','KLG',180,220), ('MSK','SPB',710,650), ('MSK','NNV',420,430),
        ('TUL','MSK',185,230), ('TUL','TUL',12,40), ('TUL','KLG',110,140), ('TUL','SPB',890,880), ('TUL','NNV',550,590),
        ('KLG','MSK',180,220), ('KLG','TUL',110,140), ('KLG','KLG',10,35), ('KLG','SPB',870,850), ('KLG','NNV',585,620);
    `);
  }
  async down(runner: QueryRunner) {
    await runner.query("drop table lanes, pickup_points, cities");
  }
}
