import { missing } from "@configuration/errors";
import type { Identity } from "@configuration/http";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { Inject, Injectable } from "@nestjs/common";

function warehouseScope(who: Identity, requested?: string) {
  if (who.warehouse && requested && requested !== who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
  return who.warehouse ?? requested;
}

@Injectable()
export class InventoryQueryService {
  constructor(@Inject(LedgerRepository) private readonly ledger: LedgerRepository) {}

  balances(who: Identity, warehouse?: string, sku?: string) {
    return this.ledger.balances(who.merchant, warehouseScope(who, warehouse), sku);
  }

  movements(who: Identity, order?: string, warehouse?: string) {
    return this.ledger.movements(who.merchant, order, warehouseScope(who, warehouse));
  }

  reconcile(who: Identity, warehouse: string) {
    warehouseScope(who, warehouse);
    return this.ledger.reconcile(who.merchant, warehouse);
  }

  recounts(who: Identity) {
    if (!who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
    return this.ledger.recounts(who.merchant, who.warehouse);
  }

  operations(merchant: string, order: string) {
    return this.ledger.operations(merchant, order);
  }

  availability(merchant: string) {
    return this.ledger.availability(merchant);
  }
}
