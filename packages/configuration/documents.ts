import { type Db, json, lock, once, type Tx } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Documents, DocumentTransaction } from "@contracts/documents";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

@Injectable()
export class DocumentsRepository implements Documents {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>) {
    return this.db.transaction().execute((tx) => work(documentTransaction(tx)));
  }
  async read<T>(merchant: string, id: string) {
    return (await sql<{ body: T }>`select body from documents where merchant=${merchant} and id=${id}`.execute(this.db))
      .rows[0]?.body;
  }
}
export function documentTransaction(tx: Tx): DocumentTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async get<T>(merchant: string, id: string) {
      await lock(tx, "document", [merchant, id]);
      return (
        await sql<{
          body: T;
        }>`select body from documents where merchant=${merchant} and id=${id} for update`.execute(tx)
      ).rows[0]?.body;
    },
    async save(merchant, id, body) {
      await sql`insert into documents values (${merchant},${id},${json(body)})
        on conflict (merchant,id) do update set body=excluded.body`.execute(tx);
    },
    publish: (event) => publish(tx, event),
  };
}
