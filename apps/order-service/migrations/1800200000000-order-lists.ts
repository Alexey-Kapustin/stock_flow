import type { MigrationInterface, QueryRunner } from "typeorm";
export class OrderLists1800200000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      create index merchant_order_page on orders(merchant,created_at desc,id desc);
      create index merchant_status_page on orders(merchant,status,created_at desc,id desc);
    `);
  }
  async down(runner: QueryRunner) {
    await runner.query("drop index merchant_order_page,merchant_status_page");
  }
}
