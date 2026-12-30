import { LedgerClient } from "@billing/clients/billing.client";
import type { InvoiceLine } from "@billing/models/tariff";
import { charge, reconcile } from "@billing/models/tariff";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { conflict, missing } from "@configuration/errors";
import type { Input } from "@configuration/validation";
import type { invoiceQuery } from "@contracts/document-lists";
import { Injectable } from "@nestjs/common";

export type Invoice = {
  invoiceId: string;
  currency: "RUB";
  total: number;
  lines: InvoiceLine[];
  consistent: boolean;
  closed: boolean;
};
export interface Store {
  lines(merchant: string, id: string): Promise<InvoiceLine[]>;
  closed(merchant: string, id: string): Promise<Invoice | undefined>;
  close(merchant: string, key: string, invoice: Invoice): Promise<Invoice>;
}
@Injectable()
export class InvoicesService {
  constructor(
    private readonly store: InvoicesRepository,
    private readonly ledger: LedgerClient,
  ) {}
  async repair(merchant: string, id: string) {
    const operations = await this.ledger.operations(merchant, id);
    const closed = await this.store.closed(merchant, id);
    if (closed) return reconcile(closed.lines, operations);
    const existing = await this.store.lines(merchant, id);
    if (reconcile(existing, operations)) return true;
    const missingLines = operations
      .filter((op) => !existing.some((line) => line.operationId === op.operationId))
      .map(charge)
      .filter((line) => !!line);
    await this.store.repair(merchant, id, missingLines);
    return reconcile(await this.store.lines(merchant, id), operations);
  }
  list(merchant: string, query: Input<typeof invoiceQuery>) {
    return this.store.list(merchant, query);
  }
  async get(merchant: string, id: string): Promise<Invoice> {
    const snapshot = await this.store.closed(merchant, id);
    if (snapshot) return snapshot;
    const lines = await this.store.lines(merchant, id);
    if (!lines.length) throw missing("INVOICE_NOT_FOUND");
    return {
      invoiceId: id,
      currency: "RUB",
      total: lines.reduce((sum, l) => sum + l.amount, 0),
      lines,
      consistent: reconcile(lines, await this.ledger.operations(merchant, id)),
      closed: false,
    };
  }
  async close(merchant: string, id: string, key: string) {
    const invoice = await this.get(merchant, id);
    if (!invoice.consistent) throw conflict("RECONCILIATION_REQUIRED");
    return this.store.close(merchant, key, { ...invoice, closed: true });
  }
}
