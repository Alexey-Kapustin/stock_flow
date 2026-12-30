import {
  type Demand,
  type Proposal,
  pickingTaskId,
  type Reservation,
  type ReservationState,
  shipmentId,
} from "@contracts";

export type Part = Proposal["parts"][number] & { partId: string };
export type Plan = { planId: string; attempt: number; cost: number; parts: Part[] };
export type Progress = Plan & { reserved: number; phase: "RESERVING" | "ROLLBACK" | "REPLAN" };
export type Shipment = Part & {
  taskId: string;
  shipmentId: string;
  reservationId: string;
  version: number;
  status: Exclude<ReservationState, "ACTIVE"> | "PLANNED" | "IN_TRANSIT" | "DELIVERED";
  carrier: string | null;
  trackingNumber?: string;
};
export type Allocation = Omit<Plan, "parts"> & { shipments: Shipment[] };

export function shipment(part: Part, reservation: Reservation): Shipment {
  return {
    ...part,
    taskId: pickingTaskId(part.partId),
    shipmentId: shipmentId(part.partId),
    reservationId: reservation.reservationId,
    version: reservation.version,
    status: reservation.state === "ACTIVE" ? "PLANNED" : reservation.state,
    carrier: reservation.carrier,
  };
}

export function planShipments(parts: Part[], reservations: Reservation[]): Shipment[] {
  const byPart = new Map(reservations.map((reservation) => [reservation.orderId, reservation]));
  return parts.map((part) => {
    const reservation = byPart.get(part.partId);
    if (!reservation) throw Error(`Missing reservation for part ${part.partId}`);
    return shipment(part, reservation);
  });
}

function isShipped(status: Shipment["status"]) {
  return status === "SHIPPED" || status === "IN_TRANSIT" || status === "DELIVERED";
}

export function aggregate(states: Shipment["status"][]) {
  if (states.every((s) => s === "DELIVERED")) return "DELIVERED";
  const shipped = states.filter(isShipped).length;
  if (shipped) return shipped === states.length ? "SHIPPED" : "PARTIALLY_SHIPPED";
  if (states.every((s) => ["CANCELLED", "EXPIRED"].includes(s))) return "CANCELLED";
  if (states.some((s) => s === "CANCELLING" || s === "CANCELLED")) return "CANCELLING";
  if (states.includes("EXCEPTION")) return "EXCEPTION";
  return states.every((s) => s === "PLANNED") ? "RESERVED" : "FULFILLING";
}

export function itemProgress(items: Demand[], shipments: Shipment[]) {
  const progress = items.map((item) => ({ ...item, shipped: 0, delivered: 0 }));
  const bySku = new Map(progress.map((item) => [item.sku, item]));
  for (const { status, items: lines } of shipments) {
    if (!isShipped(status)) continue;
    for (const { sku, quantity } of lines) {
      const item = bySku.get(sku);
      if (!item) continue;
      item.shipped += quantity;
      if (status === "DELIVERED") item.delivered += quantity;
    }
  }
  return progress;
}
