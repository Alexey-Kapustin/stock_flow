import { conflict } from "@configuration/errors";
import type { InventoryTransaction, Item } from "@inventory/services/types";
export type StorageLimit = {
  location: string;
  maxWeight: number;
  maxVolume: number;
  skus: Record<string, { weight: number; volume: number }>;
};
export async function checkCapacity(
  tx: InventoryTransaction,
  warehouse: string,
  line: Item & { location: string },
  limits: StorageLimit[],
) {
  const limit = limits.find((cell) => cell.location === line.location);
  if (!limit) throw conflict("INVALID_STORAGE_LOCATION");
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
