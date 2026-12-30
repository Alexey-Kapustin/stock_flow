import { missing } from "@configuration/errors";
import type { Actor } from "@contracts/documents";
import { Injectable } from "@nestjs/common";
import { WarehousesRepository } from "@warehouse/repositories/warehouses.repository";

@Injectable()
export class WarehousesService {
  constructor(private readonly store: WarehousesRepository) {}
  rates() {
    return this.store.rates();
  }
  async targets(who: Actor, id: string) {
    if (who.warehouse !== id) throw missing("WAREHOUSE_NOT_FOUND");
    const warehouses = await this.rates();
    if (!warehouses.some((row) => row.warehouseId === id)) throw missing("WAREHOUSE_NOT_FOUND");
    return warehouses
      .filter((row) => row.warehouseId !== id)
      .map(({ warehouseId, name, cityId }) => ({ warehouseId, name, cityId }));
  }
  storage(id: string, cells?: string[]) {
    return this.store.storage(id, cells);
  }
  async layout(value: string, warehouse?: string) {
    if (warehouse && warehouse !== value) throw missing("WAREHOUSE_NOT_FOUND");
    return this.store.layout(value);
  }
  passage(who: Actor, key: string, warehouse: string, passageId: string, blocked: boolean) {
    if (who.warehouse !== warehouse) throw missing("WAREHOUSE_NOT_FOUND");
    return this.store.passage(who.merchant, key, warehouse, passageId, blocked);
  }
}
