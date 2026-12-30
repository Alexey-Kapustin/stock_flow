import { type Db, once, requiredRow } from "@configuration/database";
import { missing } from "@configuration/errors";
import { DATABASE } from "@configuration/tokens";
import type { WarehouseOrigin } from "@contracts";
import type { Passage, WalkNode } from "@contracts/layout";
import type { StorageCell, WarehouseLocation } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";
import { LocationEntity } from "@warehouse/entities/location.entity";
import { WarehouseEntity } from "@warehouse/entities/warehouse.entity";
import { In } from "typeorm";

function locationView(row: LocationEntity): WarehouseLocation {
  const { warehouse: _warehouse, width, depth, height, ...location } = row;
  return { ...location, dimensions: width && depth && height ? { width, depth, height } : undefined };
}

@Injectable()
export class WarehousesRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async storage(warehouse: string, ids?: string[]): Promise<StorageCell[]> {
    const cells = await this.db
      .getRepository(LocationEntity)
      .findBy({ warehouse, kind: "STORAGE", blocked: false, ...(ids && { id: In(ids) }) });
    return cells.map(locationView).map(({ id, maxWeight, maxVolume, x, y, dimensions }) => ({
      location: id,
      maxWeight,
      maxVolume,
      x,
      y,
      dimensions,
    }));
  }
  rates(): Promise<WarehouseOrigin[]> {
    return this.db.sql<
      WarehouseOrigin[]
    >`select w.id as "warehouseId", w.name,w.city_id as "cityId",w.latitude,w.longitude,
      r.cost,r.dispatch_minutes as "dispatchMinutes",r.distance_km as "distanceKm"
      from warehouses w join shipping_rates r on w.id=r.warehouse order by w.id`;
  }
  layout(warehouse: string) {
    return this.db.transaction("REPEATABLE READ", async (tx) => {
      const row = await tx.findOneBy(WarehouseEntity, { id: warehouse });
      if (!row) throw missing("WAREHOUSE_NOT_FOUND");
      const nodes = await tx.sql<WalkNode[]>`select id,x,y from walk_nodes where warehouse=${warehouse} order by id`;
      const passages = await tx.sql<Passage[]>`select id,source,target,distance,one_way as "oneWay",blocked
        from passages where warehouse=${warehouse} order by id`;
      const locations = await tx.find(LocationEntity, { where: { warehouse }, order: { zone: "ASC", id: "ASC" } });
      return {
        warehouseId: warehouse,
        cityId: row.cityId,
        latitude: row.latitude,
        longitude: row.longitude,
        layoutVersion: row.layoutVersion,
        nodes,
        passages,
        locations: locations.map(locationView),
      };
    });
  }
  passage(merchant: string, key: string, warehouse: string, passageId: string, blocked: boolean) {
    return this.db.transaction((tx) =>
      once(tx, merchant, "passage", key, { warehouse, passageId, blocked }, async () => {
        const [row] = await tx.sql<
          { blocked: boolean }[]
        >`select blocked from passages where warehouse=${warehouse} and id=${passageId} for update`;
        if (!row) throw missing("PASSAGE_NOT_FOUND");
        if (row.blocked !== blocked) {
          await tx.sql`update passages set blocked=${blocked} where warehouse=${warehouse} and id=${passageId}`;
          await tx.sql`update warehouses set layout_version=layout_version+1 where id=${warehouse}`;
        }
        const { layoutVersion } = requiredRow(
          await tx.sql<
            { layoutVersion: number }[]
          >`select layout_version as "layoutVersion" from warehouses where id=${warehouse}`,
        );
        return { warehouseId: warehouse, passageId, blocked, layoutVersion };
      }),
    );
  }
}
