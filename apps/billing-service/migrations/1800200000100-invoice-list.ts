import type { MigrationInterface, QueryRunner } from "typeorm";
export class InvoiceList1800200000100 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query("create index merchant_invoice_page on invoice_lines(merchant,invoice)");
  }
  async down(runner: QueryRunner) {
    await runner.query("drop index merchant_invoice_page");
  }
}
