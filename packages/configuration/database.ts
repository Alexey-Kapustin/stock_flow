import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { conflict } from "@configuration/errors";
import { fingerprint } from "@contracts/fingerprint";
import type { JsonObject, JsonValue } from "@contracts/json";
import { Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import { Pool } from "pg";

export { fingerprint };

export type Db = Kysely<Record<string, never>>;
export type Tx = Transaction<Record<string, never>>;
export const identifier = (prefix: string) => `${prefix}-${randomUUID()}`;
export const json = (value: JsonValue) => sql`${JSON.stringify(value)}::jsonb`;

export function requiredRow<T>(result: { rows: T[] }): T {
  const [row] = result.rows;
  if (row === undefined) throw new Error("Expected a row from PostgreSQL");
  return row;
}

export function database() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  return new Kysely<Record<string, never>>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString, max: 16, connectionTimeoutMillis: 2500 }),
    }),
  });
}

export async function migrate(db: Db, directory: string) {
  await db.transaction().execute(async (tx) => {
    await sql`select pg_advisory_xact_lock(hashtext(current_schema()), 108)`.execute(tx);
    await sql`create table if not exists schema_migrations (name text primary key)`.execute(tx);
    const shared = join(import.meta.dir, "../messaging/000-shared.sql");
    const files = [
      shared,
      join(import.meta.dir, "../resilience/001-recovery.sql"),
      ...(await readdir(directory))
        .filter((name) => name.endsWith(".sql"))
        .sort()
        .map((name) => join(directory, name)),
    ];
    const applied = await sql<{ name: string }>`select name from schema_migrations`.execute(tx);
    for (const file of files) {
      const name = file.split("/").at(-1)!;
      if (applied.rows.some((row) => row.name === name)) continue;
      await sql.raw(await readFile(file, "utf8")).execute(tx);
      await sql`insert into schema_migrations values (${name})`.execute(tx);
    }
  });
}

export async function lock(tx: Tx, namespace: string, parts: readonly string[]) {
  await sql`select pg_advisory_xact_lock(hashtext(current_schema() || ':' || ${namespace}), hashtext(${JSON.stringify(parts)}))`.execute(
    tx,
  );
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
  const old = await sql<{ fingerprint: string; response: T }>`
    select fingerprint, response from commands where merchant_id = ${merchant} and kind = ${kind} and key = ${key}
  `.execute(tx);
  if (old.rows[0]) {
    if (old.rows[0].fingerprint !== hash) throw conflict("IDEMPOTENCY_CONFLICT");
    return old.rows[0].response;
  }
  const response = await run();
  await sql`insert into commands values (${merchant}, ${kind}, ${key}, ${hash}, ${json(response)})`.execute(tx);
  return response;
}
