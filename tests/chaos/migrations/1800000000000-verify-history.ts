import type { MigrationInterface, QueryRunner } from "typeorm";

export class VerifyHistory1800000000000 implements MigrationInterface {
  static fail = true;

  async up(runner: QueryRunner) {
    await runner.query("create table effects(id text)");
    if (VerifyHistory1800000000000.fail) throw new Error("migration interrupted");
  }

  async down(runner: QueryRunner) {
    await runner.query("drop table effects");
  }
}
