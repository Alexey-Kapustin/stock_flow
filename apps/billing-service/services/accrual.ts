import { charge } from "@billing/models/tariff";
import type { Event } from "@contracts";

export function operationCharge(event: Event) {
  if (event.type === "inventory.reservation.shipped.v1") {
    const { operationId, lines } = event.data;
    if (!operationId) return;
    return charge({ operationId, kind: "SHIP", quantity: lines.reduce((sum, line) => sum + line.picked, 0) });
  }
  if (event.type === "inventory.return.inspected.v1") {
    const { operationId, action, items } = event.data;
    if (action === "QUARANTINE") return;
    return charge({
      operationId,
      kind: action,
      quantity: items.reduce((sum, line) => sum + line.quantity, 0),
    });
  }
}
