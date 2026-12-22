import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { type Db, json, once, type Tx } from "../../../packages/configuration/database";
import { DATABASE } from "../../../packages/configuration/tokens";
import type { Charge } from "../models/tariff";
import type { Store } from "../services/invoices.service";

type Invoice = Awaited<ReturnType<Store["close"]>>;
export async function accrue(tx: Tx, merchant: string, id: string, source: string, line: Charge) {
  await sql`insert into invoice_lines values (${merchant},${id},${line.operationId},${line.kind},
    ${line.quantity},${line.tariff},${line.rate},${line.amount},${source}) on conflict do nothing`.execute(tx);
}

@Injectable()
export class InvoicesRepository implements Store {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async lines(merchant: string, id: string) {
    return (
      await sql<Charge>`select operation as "operationId",kind,quantity,rate,tariff,amount::float8 as amount,source
        from invoice_lines where merchant=${merchant} and invoice=${id} order by operation`.execute(this.db)
    ).rows;
  }
  async closed(merchant: string, id: string) {
    return (
      await sql<{ snapshot: Invoice }>`select snapshot from closed_invoices
        where merchant=${merchant} and invoice=${id}`.execute(this.db)
    ).rows[0]?.snapshot;
  }
  close(merchant: string, key: string, invoice: Invoice) {
    const id = invoice.invoiceId;
    return this.db.transaction().execute((tx) =>
      once(tx, merchant, "close", key, { id }, async () => {
        await sql`insert into closed_invoices values (${merchant},${id},${json(invoice)}) on conflict do nothing`.execute(
          tx,
        );
        return (
          await sql<{ snapshot: Invoice }>`select snapshot from closed_invoices
          where merchant=${merchant} and invoice=${id}`.execute(tx)
        ).rows[0].snapshot;
      }),
    );
  }
}
