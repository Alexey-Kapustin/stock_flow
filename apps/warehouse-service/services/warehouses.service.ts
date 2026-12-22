import { Inject, Injectable } from "@nestjs/common";
import { WarehousesRepository } from "../repositories/warehouses.repository";

import { missing } from "../../../packages/configuration/errors";

@Injectable()
export class WarehousesService {
  constructor(@Inject(WarehousesRepository) private readonly store: WarehousesRepository) {}
  rates() {
    return this.store.rates();
  }
  storage(id: string) {
    return this.store.storage(id);
  }
  async layout(value: string, warehouse?: string) {
    if (warehouse && warehouse !== value) throw missing("WAREHOUSE_NOT_FOUND");
    const locations = await this.store.layout(value);
    if (!locations.length) throw missing("WAREHOUSE_NOT_FOUND");
    return { warehouseId: value, locations };
  }
}
