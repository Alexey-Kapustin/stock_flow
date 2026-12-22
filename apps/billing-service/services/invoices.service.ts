import { Inject, Injectable } from "@nestjs/common";
import { InvoicesRepository } from "../repositories/invoices.repository";
import { LedgerClient } from "../clients/billing.client";
import { conflict, missing } from "../../../packages/configuration/errors";
import { reconcile, type Charge } from "../models/tariff";

type Invoice = {
  invoiceId: string;
  currency: string;
  total: number;
  lines: Charge[];
  consistent: boolean;
  closed: boolean;
};
export interface Store {
  lines(merchant: string, id: string): Promise<Charge[]>;
  closed(merchant: string, id: string): Promise<Invoice | undefined>;
  close(merchant: string, key: string, invoice: Invoice): Promise<Invoice>;
}
@Injectable()
export class InvoicesService {
  constructor(
    @Inject(InvoicesRepository) private readonly store: InvoicesRepository,
    @Inject(LedgerClient) private readonly ledger: LedgerClient,
  ) {}
  async get(merchant: string, id: string) {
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
