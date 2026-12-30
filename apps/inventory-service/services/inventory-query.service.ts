import type { Identity } from "@configuration/auth";
import { missing } from "@configuration/errors";
import { listPage, pageSize, warehouseScope } from "@configuration/lists";
import type { BalanceQuery, MovementQuery, RecountQuery } from "@contracts/warehouse-lists";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { Injectable } from "@nestjs/common";

@Injectable()
export class InventoryQueryService {
  constructor(private readonly ledger: LedgerRepository) {}

  balances(who: Identity, query: BalanceQuery = {}) {
    const warehouseId = warehouseScope(who, query.warehouseId);
    const limit = pageSize(query);
    return this.ledger
      .balances(who.merchant, { ...query, warehouseId, limit })
      .then((rows) =>
        limit
          ? listPage("inventory", rows, limit, (row) =>
              [row.warehouseId, row.sku, row.lot, row.location, row.state].join("~"),
            )
          : rows,
      );
  }

  movements(who: Identity, query: MovementQuery = {}) {
    const warehouseId = warehouseScope(who, query.warehouseId);
    const limit = pageSize(query);
    return this.ledger
      .movements(who.merchant, { ...query, warehouseId, limit })
      .then((rows) => (limit ? listPage("movements", rows, limit, (row) => row.id) : rows));
  }

  reconcile(who: Identity, warehouse: string) {
    warehouseScope(who, warehouse);
    return this.ledger.reconcile(who.merchant, warehouse);
  }

  async recounts(who: Identity, query: RecountQuery) {
    if (!who.warehouse) throw missing("WAREHOUSE_NOT_FOUND");
    const limit = pageSize(query);
    const rows = await this.ledger.recounts(who.merchant, who.warehouse, { ...query, limit });
    return limit ? listPage("recounts", rows, limit, (row) => row.id) : rows;
  }

  remaining(merchant: string, id: string) {
    return this.ledger.remaining(merchant, id);
  }

  operations(merchant: string, order: string) {
    return this.ledger.operations(merchant, order);
  }

  availability(merchant: string) {
    return this.ledger.availability(merchant);
  }
}
