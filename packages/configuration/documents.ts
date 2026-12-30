import { type Db, lock, once, type Tx } from "@configuration/database";
import { DocumentEntity } from "@configuration/document.entity";
import { DATABASE } from "@configuration/tokens";
import type { Documents, DocumentTransaction } from "@contracts/documents";
import type { JsonValue } from "@contracts/json";
import { publish } from "@messaging";
import { Inject, Injectable } from "@nestjs/common";
import type { z } from "zod";

@Injectable()
export class DocumentsRepository implements Documents {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>) {
    return this.db.transaction((tx) => work(documentTransaction(tx)));
  }

  async list<T extends JsonValue>(
    merchant: string,
    schema: z.ZodType<T>,
    filters: Record<string, string | undefined>,
    limit: number,
    cursor?: string,
  ) {
    const rows = await this.db.sql<{ body: unknown }[]>`select body from documents
      where merchant=${merchant} and id>${cursor ?? ""} and body @> ${JSON.stringify(filters)}::jsonb
      order by id limit ${limit + 1}`;
    return rows.map(({ body }) => schema.parse(body));
  }
  async read<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined> {
    const row = await this.db.getRepository(DocumentEntity).findOneBy({ merchant, id });
    return row ? schema.parse(row.body) : undefined;
  }
}
export function documentTransaction(tx: Tx): DocumentTransaction {
  return {
    once: (merchant, kind, key, payload, run) => once(tx, merchant, kind, key, payload, run),
    async get<T extends JsonValue>(merchant: string, id: string, schema: z.ZodType<T>): Promise<T | undefined> {
      await lock(tx, "document", [merchant, id]);
      const row = await tx.findOne(DocumentEntity, { where: { merchant, id }, lock: { mode: "pessimistic_write" } });
      return row ? schema.parse(row.body) : undefined;
    },
    async save(merchant, id, body) {
      await tx.sql`insert into documents (merchant,id,body) values (${merchant},${id},${JSON.stringify(body)}::jsonb) on conflict (merchant,id) do update set body=excluded.body`;
    },
    publish: (event) => publish(tx, event),
  };
}
