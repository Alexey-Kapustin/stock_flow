import { ClosedInvoiceEntity } from "@billing/entities/closed-invoice.entity";
import { InvoiceLineEntity } from "@billing/entities/invoice-line.entity";
import type { Charge, InvoiceLine } from "@billing/models/tariff";
import type { Invoice, Store } from "@billing/services/invoices.service";
import { type Db, once, type Tx } from "@configuration/database";
import { listPage } from "@configuration/lists";
import { DATABASE } from "@configuration/tokens";
import type { Input } from "@configuration/validation";
import type { invoiceQuery, invoiceRow } from "@contracts/document-lists";
import { Inject, Injectable } from "@nestjs/common";

export async function accrue(tx: Tx, merchant: string, id: string, source: string, line: Charge) {
  await tx.sql`insert into invoice_lines values (${merchant},${id},${line.operationId},${line.kind},
    ${line.quantity},${line.tariff},${line.rate},${line.amount},${source}) on conflict do nothing`;
}

@Injectable()
export class InvoicesRepository implements Store {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  repair(merchant: string, id: string, lines: Charge[]) {
    return this.db.transaction(async (tx) => {
      if (await tx.existsBy(ClosedInvoiceEntity, { merchant, invoice: id })) return;
      for (const line of lines) await accrue(tx, merchant, id, "ledger:" + line.operationId, line);
    });
  }
  async list(merchant: string, { orderId, closed, limit, cursor }: Input<typeof invoiceQuery>) {
    const rows = await this.db.sql<Input<typeof invoiceRow>[]>`
      select l.invoice as "invoiceId", l.invoice as "orderId", c.invoice is not null as closed, 'RUB' as currency,
        coalesce((c.snapshot->>'total')::float8,sum(l.amount)::float8) as total,
        coalesce(jsonb_array_length(c.snapshot->'lines'),count(*)::int) as "lineCount"
      from invoice_lines l left join closed_invoices c using(merchant,invoice)
      where l.merchant=${merchant} and l.invoice>${cursor ?? ""}
        and (${orderId ?? null}::text is null or l.invoice=${orderId ?? null})
        and (${closed ?? null}::boolean is null or (c.invoice is not null)=${closed ?? null})
      group by l.invoice,c.merchant,c.invoice order by l.invoice limit ${limit + 1}`;
    return listPage("invoices", rows, limit, (row) => row.invoiceId);
  }
  lines(merchant: string, invoice: string): Promise<InvoiceLine[]> {
    return this.db.getRepository(InvoiceLineEntity).find({
      select: { operationId: true, kind: true, quantity: true, rate: true, tariff: true, amount: true, source: true },
      where: { merchant, invoice },
      order: { operationId: "ASC" },
    });
  }
  async closed(merchant: string, invoice: string) {
    return (await this.db.getRepository(ClosedInvoiceEntity).findOneBy({ merchant, invoice }))?.snapshot;
  }
  close(merchant: string, key: string, invoice: Invoice) {
    const id = invoice.invoiceId;
    return this.db.transaction((tx) =>
      once(tx, merchant, "close", key, { id }, async () => {
        await tx.sql`insert into closed_invoices values (${merchant},${id},${JSON.stringify(invoice)}::jsonb) on conflict do nothing`;
        return (await tx.findOneByOrFail(ClosedInvoiceEntity, { merchant, invoice: id })).snapshot;
      }),
    );
  }
}
