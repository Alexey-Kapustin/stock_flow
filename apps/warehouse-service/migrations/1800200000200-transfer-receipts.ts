import type { MigrationInterface, QueryRunner } from "typeorm";
export class TransferReceipts1800200000200 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(
      `create index transfer_receipts on commands(merchant_id,(response->>'transferId')) where kind='arrival'`,
    );
  }
  async down(runner: QueryRunner) {
    await runner.query("drop index transfer_receipts");
  }
}
