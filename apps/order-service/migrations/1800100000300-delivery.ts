import type { MigrationInterface, QueryRunner } from "typeorm";

export class OrderDelivery1800100000300 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      create table order_recipients (
        order_id text primary key references orders, revision bigint generated always as identity unique,
        customer_id text, recipient jsonb not null, next_sync timestamptz, attempts integer not null default 0,
        check (customer_id is not null or next_sync is null)
      );
      create index recipient_history on order_recipients(customer_id, revision desc) where customer_id is not null;
      create index customer_sync_due on order_recipients(next_sync) where next_sync is not null;
      create table order_delivery (
        order_id text primary key references orders, delivery jsonb not null, estimated_delivery_at timestamptz
      );
    `);
  }
  async down(runner: QueryRunner) {
    await runner.query("drop table order_delivery, order_recipients");
  }
}
