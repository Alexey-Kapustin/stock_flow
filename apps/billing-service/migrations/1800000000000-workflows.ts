import { PostgresWorkflowStore } from "@nestjs/workflows/postgres";
import type { MigrationInterface, QueryRunner } from "typeorm";

export const workflowSchema = "billing_workflows";
export class BillingWorkflows1800000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    // provision.sql creates the schema. The service role cannot create schemas.
    const sql = PostgresWorkflowStore.migrationSql({ schema: workflowSchema, from: 0, to: 1 });
    await runner.query(sql.replace(`CREATE SCHEMA IF NOT EXISTS "${workflowSchema}";`, ""));
  }
  async down() {
    throw new Error("Workflow journal migrations are forward-only");
  }
}
