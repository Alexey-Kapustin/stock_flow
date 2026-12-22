import { reservation, type Event } from "../../../packages/contracts";
import { charge } from "../models/tariff";
import { returnedStock } from "../../../packages/contracts/network";

export function operationCharge(event: Event) {
  if (event.type !== "inventory.reservation.shipped.v1" && event.type !== "inventory.return.inspected.v1") return;
  const { operationId } = event.data as { operationId?: string };
  if (!operationId) return;
  if (event.type === "inventory.reservation.shipped.v1") {
    const row = reservation.parse(event.data);
    return charge({ operationId, kind: "SHIP", quantity: row.lines.reduce((sum, line) => sum + line.picked, 0) });
  }
  const row = returnedStock.strip().parse(event.data);
  return charge({
    operationId,
    kind: row.action,
    quantity: row.items.reduce((sum, line) => sum + line.quantity, 0),
  });
}
