import { LedgerClient } from "@billing/clients/billing.client";
import type { InvoiceLine } from "@billing/models/tariff";
import { reconcile } from "@billing/models/tariff";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { conflict, missing } from "@configuration/errors";
import { Inject, Injectable } from "@nestjs/common";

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
    @Inject(InvoicesRepository) private readonly store: InvoicesRepository,
    @Inject(LedgerClient) private readonly ledger: LedgerClient,
  ) {}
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
