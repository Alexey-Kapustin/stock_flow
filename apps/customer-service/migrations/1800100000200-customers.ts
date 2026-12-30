import type { MigrationInterface, QueryRunner } from "typeorm";

export class Customers1800100000200 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      create table customers (
        merchant text not null, id text not null, external_id text not null,
        full_name text not null, phone text not null, email text,
        revision bigint not null check (revision>0), last_order_at timestamptz not null,
        primary key(merchant,id), unique(merchant,external_id)
      );
      create table customer_addresses (
        merchant text not null, customer_id text not null, fingerprint text not null,
        address jsonb not null, revision bigint not null check (revision>0),
        primary key(merchant,customer_id,fingerprint),
        foreign key(merchant,customer_id) references customers(merchant,id)
      );
    `);
  }
  async down(runner: QueryRunner) {
    await runner.query("drop table customer_addresses, customers");
  }
}
