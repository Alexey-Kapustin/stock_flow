import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { conflict } from "@configuration/errors";
import { fingerprint } from "@contracts/fingerprint";
import type { JsonObject, JsonValue } from "@contracts/json";
import { DataSource, type EntityManager, MigrationExecutor, type MigrationInterface } from "typeorm";

export { fingerprint };
export type Db = DataSource;
export type Tx = EntityManager;
// PostgreSQL UPDATE and DELETE via TypeORM's SQL tag return a pair, even without RETURNING.
export type PgMutation<T = unknown> = [rows: T[], affected: number];
export type DatabaseOptions = {
  entities?: (new () => object)[];
  migrations?: (new () => MigrationInterface)[];
  url?: string;
  schema?: string;
};
export const identifier = (prefix: string) => `${prefix}-${randomUUID()}`;
export function requiredRow<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("Expected a row from PostgreSQL");
  return row;
}

export function database({ entities, migrations, url = process.env.DATABASE_URL, schema }: DatabaseOptions = {}) {
  if (!url) throw new Error("DATABASE_URL is required");
  if (schema && !/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("Invalid schema");
  return new DataSource({
    type: "postgres",
    url,
    schema,
    entities,
    migrations,
    synchronize: false,
    migrationsRun: false,
    migrationsTableName: "typeorm_migrations",
    invalidWhereValuesBehavior: { null: "throw", undefined: "throw" },
    extra: { max: 16, connectionTimeoutMillis: 2500, ...(schema && { options: "-c search_path=" + schema }) },
  });
}

export async function migrate(db: Db, directory: string) {
  await db.transaction(async (tx) => {
    await tx.sql`select pg_advisory_xact_lock(hashtext(current_schema()), 108)`;
    await tx.sql`create table if not exists schema_migrations (name text primary key)`;
    const files = [
      join(import.meta.dir, "../messaging/000-shared.sql"),
      join(import.meta.dir, "../resilience/001-recovery.sql"),
      ...(await readdir(directory))
        .filter((name) => name.endsWith(".sql"))
        .sort()
        .map((name) => join(directory, name)),
    ];
    const applied = await tx.sql<{ name: string }[]>`select name from schema_migrations`;
    for (const file of files) {
      const name = basename(file);
      if (applied.some((row) => row.name === name)) continue;
      await tx.query(await readFile(file, "utf8"));
      await tx.sql`insert into schema_migrations values (${name})`;
    }
    // Both histories share the same transaction, search path, and advisory lock.
    await new MigrationExecutor(db, tx.queryRunner).executePendingMigrations();
  });
}

export async function lock(tx: Tx, namespace: string, parts: readonly string[]) {
  await tx.sql`select pg_advisory_xact_lock(hashtext(current_schema() || ':' || ${namespace}), hashtext(${JSON.stringify(parts)}))`;
}

export async function once<T extends JsonValue>(
  tx: Tx,
  merchant: string,
  kind: string,
  key: string,
  payload: JsonObject,
  run: () => Promise<T>,
): Promise<T> {
  await lock(tx, "command", [merchant, kind, key]);
  const hash = fingerprint(payload);
  const [old] = await tx.sql<{ fingerprint: string; response: T }[]>`
    select fingerprint, response from commands where merchant_id = ${merchant} and kind = ${kind} and key = ${key}
  `;
  if (old) {
    if (old.fingerprint !== hash) throw conflict("IDEMPOTENCY_CONFLICT");
    return old.response;
  }
  const response = await run();
  await tx.sql`insert into commands values (${merchant}, ${kind}, ${key}, ${hash}, ${JSON.stringify(response)}::jsonb)`;
  return response;
}
