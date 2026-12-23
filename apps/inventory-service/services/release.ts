import { conflict } from "@configuration/errors";
import type { ReservationLine } from "@contracts";
import { remaining, requireState } from "@inventory/models/reservation";
import {
  type InventoryTransaction,
  type MoveContext,
  point,
  type ReservationRecord,
  type Transition,
} from "@inventory/services/types";

export async function cancelReservation(
  tx: InventoryTransaction,
  ctx: MoveContext,
  row: ReservationRecord,
  items: ReservationLine[],
): Promise<Transition | null> {
  if (row.state === "CANCELLED" || row.state === "CANCELLING") return null;
  requireState(row, "ACTIVE", "PICKING", "PICKED", "PACKED", "EXCEPTION");
  if (!row.planId && row.state === "ACTIVE" && row.expired) throw conflict("RESERVATION_EXPIRED");
  if (row.offline) {
    for (const line of items) {
      const quantity = remaining(line);
      if (!quantity) continue;
      const dispute = { ...line, ...ctx, orderId: row.orderId, quantity };
      await tx.move(ctx, "OFFLINE_HOLD", dispute, point(line.location, "RESERVED"), point(line.location, "DISPUTED"));
      await tx.addDispute(dispute, line.lineId);
    }
  } else {
    await release(tx, ctx, items);
  }
  return items.some((item) => item.picked > 0)
    ? { state: "CANCELLING", event: "cancelling" }
    : { state: "CANCELLED", event: "cancelled" };
}

export async function release(tx: InventoryTransaction, ctx: MoveContext, items: ReservationLine[]) {
  for (const item of items) {
    const quantity = remaining(item);
    if (quantity)
      await tx.move(
        ctx,
        "RELEASE",
        { ...item, quantity },
        point(item.location, "RESERVED"),
        point(item.location, "AVAILABLE"),
      );
  }
}
