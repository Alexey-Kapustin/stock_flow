import { conflict } from "@configuration/errors";
import type { StorageLimit } from "@contracts/network";
import type { InventoryTransaction, Item } from "@inventory/services/types";

export type { StorageLimit };
export async function checkCapacity(
  tx: Pick<InventoryTransaction, "occupied">,
  warehouse: string,
  line: Item & { location: string },
  limits: StorageLimit[],
) {
  const limit = limits.find((cell) => cell.location === line.location);
  if (!limit) throw conflict("INVALID_STORAGE_LOCATION");
  if (limit.dimensions) {
    const item = limit.skus[line.sku]?.dimensions;
    if (!item) throw conflict("UNKNOWN_SKU_DIMENSIONS");
    const sides = Object.values(limit.dimensions).sort((a, b) => a - b);
    if (
      Object.values(item)
        .sort((a, b) => a - b)
        .some((size, i) => size > sides[i]!)
    )
      throw conflict("ITEM_DOES_NOT_FIT");
  }
  const occupied = await tx.occupied(warehouse, line.location);
  const load = [...occupied, line].reduce(
    (total, entry) => {
      const unit = limit.skus[entry.sku];
      if (!unit) throw conflict("UNKNOWN_SKU_DIMENSIONS");
      return {
        weight: total.weight + entry.quantity * unit.weight,
        volume: total.volume + entry.quantity * unit.volume,
      };
    },
    { weight: 0, volume: 0 },
  );
  if (load.weight > limit.maxWeight || load.volume > limit.maxVolume) throw conflict("LOCATION_CAPACITY_EXCEEDED");
}
