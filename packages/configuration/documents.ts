import { type Db, json, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Documents, DocumentTransaction } from "@contracts/documents";
import type { JsonValue } from "@contracts/json";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { z } from "zod";

@Injectable()
export class DocumentsRepository implements Documents {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>) {
    return this.db.transaction().execute((tx) => work(documentTransaction(tx)));
  }
  async read<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined> {
    const row = (
      await sql<{ body: JsonValue }>`select body from documents where merchant=${merchant} and id=${id}`.execute(
        this.db,
      )
    ).rows.at(0);
    return row && schema.parse(row.body);
  }
}
export function documentTransaction(tx: Tx): DocumentTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async get<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined> {
      await lock(tx, "document", [merchant, id]);
      const row = (
        await sql<{
          body: JsonValue;
        }>`select body from documents where merchant=${merchant} and id=${id} for update`.execute(tx)
      ).rows.at(0);
      return row && schema.parse(row.body);
    },
    async save(merchant, id, body) {
      await sql`insert into documents values (${merchant},${id},${json(body)})
        on conflict (merchant,id) do update set body=excluded.body`.execute(tx);
    },
    publish: (event) => publish(tx, event),
  };
}
