import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { ShippingRate } from "@contracts";
import type { StorageCell, WarehouseLocation } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";
import { LocationEntity } from "@warehouse/entities/location.entity";
import { ShippingRateEntity } from "@warehouse/entities/shipping-rate.entity";

@Injectable()
export class WarehousesRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async storage(warehouse: string): Promise<StorageCell[]> {
    const cells = await this.db.getRepository(LocationEntity).findBy({ warehouse, kind: "STORAGE", blocked: false });
    return cells.map(({ id, maxWeight, maxVolume, x, y }) => ({ location: id, maxWeight, maxVolume, x, y }));
  }
  rates(): Promise<ShippingRate[]> {
    return this.db.getRepository(ShippingRateEntity).find({ order: { warehouseId: "ASC" } });
  }
  layout(warehouse: string): Promise<WarehouseLocation[]> {
    return this.db.getRepository(LocationEntity).find({
      select: { zone: true, id: true, kind: true, maxWeight: true, maxVolume: true, x: true, y: true, blocked: true },
      where: { warehouse },
      order: { zone: "ASC", id: "ASC" },
    });
  }
}
