import type { ReservationLine } from "@contracts";
import { type InventoryTransaction, type Item, type MoveContext, point, type Scope } from "@inventory/services/types";

export async function allocate(tx: InventoryTransaction, scope: Scope, items: Item[]) {
  const candidates = await tx.candidates(
    scope,
    items.map((line) => line.sku),
  );
  const bySku = new Map<string, typeof candidates>();
  for (const row of candidates) {
    const group = bySku.get(row.sku);
    if (group) group.push(row);
    else bySku.set(row.sku, [row]);
  }
  const picked: ReservationLine[] = [];
  for (const item of items) {
    let needed = item.quantity;
    for (const row of bySku.get(item.sku) ?? []) {
      if (!needed) break;
      const quantity = Math.min(row.quantity, needed);
      picked.push({ ...row, lineId: tx.identify("line"), quantity, picked: 0, disputed: 0 });
      needed -= quantity;
    }
    if (needed) return null;
  }
  return picked;
}
export async function allocateLines(
  tx: InventoryTransaction,
  ctx: MoveContext,
  reservationId: string,
  items: ReservationLine[],
) {
  for (const line of items) {
    await tx.move(ctx, "RESERVE", line, point(line.location, "AVAILABLE"), point(line.location, "RESERVED"));
    await tx.addLine(reservationId, line);
  }
}
