import { type FulfillmentAction, type ReservationLine, shippingLocation } from "@contracts";
import { requireState } from "@inventory/models/reservation";
import { pick } from "@inventory/services/picking";
import { cancelReservation } from "@inventory/services/release";
import {
  type InventoryTransaction,
  type MoveContext,
  type Point,
  point,
  type ReservationRecord,
  type Transition,
} from "@inventory/services/types";

export async function transition(
  tx: InventoryTransaction,
  ctx: MoveContext,
  row: ReservationRecord,
  items: ReservationLine[],
  action: FulfillmentAction,
): Promise<Transition | null> {
  async function movePicked(
    kind: "PACK" | "SHIP" | "RETURN",
    from: Point,
    destination: (line: ReservationLine) => Point,
  ) {
    for (const line of items) {
      if (line.picked) await tx.move(ctx, kind, { ...line, quantity: line.picked }, from, destination(line));
    }
  }
  switch (action.type) {
    case "claim":
    case "scan":
    case "shortage":
    case "replace":
      return pick(tx, ctx, row, items, action);
    case "cancel":
      return cancelReservation(tx, ctx, row, items);
    case "pack":
      requireState(row, "PICKED");
      await movePicked("PACK", point(row.tote!, "PICKED"), () => point(action.station, "PACKED"));
      return { state: "PACKED", event: "packed", station: action.station };
    case "dispatch":
      requireState(row, "PACKED");
      await movePicked("SHIP", point(row.station ?? shippingLocation, "PACKED"), () => point(action.carrier));
      return { state: "SHIPPED", event: "shipped", carrier: action.carrier };
    case "return": {
      requireState(row, "CANCELLING");
      const packed = await tx.wasPacked(ctx.merchant, row.orderId);
      const from = packed ? point(row.station ?? shippingLocation, "PACKED") : point(row.tote!, "PICKED");
      await movePicked("RETURN", from, (line) => point(line.location, "AVAILABLE"));
      return { state: "CANCELLED", event: "cancelled" };
    }
  }
}
