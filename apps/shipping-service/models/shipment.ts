import { shipmentId, type Reservation } from "../../../packages/contracts";
import type { Shipment, Tracking } from "../../../packages/contracts/network";

export function dispatched(row: Reservation): Shipment {
  return {
    reservationId: row.reservationId,
    orderId: row.parentId ?? row.orderId,
    shipmentId: shipmentId(row.orderId),
    warehouseId: row.warehouseId,
    carrier: row.carrier!,
    status: "SHIPPED",
    trackingNumber: "VC-" + row.orderId,
    lines: row.lines
      .filter((l) => l.picked)
      .map(({ sku, lot, location, picked }) => ({ sku, lot, location, quantity: picked })),
  };
}

export function advance(current: Shipment, event: Tracking): Shipment {
  return current.status === "DELIVERED" || current.status === event.status
    ? current
    : { ...current, status: event.status };
}
