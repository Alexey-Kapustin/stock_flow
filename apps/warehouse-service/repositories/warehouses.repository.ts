import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { ShippingRate } from "@contracts";
import type { StorageCell, WarehouseLocation } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";

@Injectable()
export class WarehousesRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async storage(warehouse: string) {
    return (
      await sql<StorageCell>`select id as location, max_weight as "maxWeight", max_volume as "maxVolume", x, y
        from locations where warehouse=${warehouse} and kind='STORAGE' and not blocked`.execute(this.db)
    ).rows;
  }
  async rates() {
    return (
      await sql<ShippingRate>`select warehouse as "warehouseId", cost, dispatch_minutes as "dispatchMinutes",
        distance_km as "distanceKm" from shipping_rates order by warehouse`.execute(this.db)
    ).rows;
  }
  async layout(id: string) {
    return (
      await sql<WarehouseLocation>`select zone, id, kind, max_weight as "maxWeight", max_volume as "maxVolume", x, y, blocked from locations
        where warehouse = ${id} order by zone, id`.execute(this.db)
    ).rows;
  }
}
