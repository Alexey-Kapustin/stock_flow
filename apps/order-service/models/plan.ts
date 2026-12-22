import { type Demand, pickingTaskId, type Reservation, type ReservationState, shipmentId } from "@contracts";

export type Part = { partId: string; warehouseId: string; items: Demand[] };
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

export function aggregate(states: Shipment["status"][]) {
  if (states.every((s) => s === "DELIVERED")) return "DELIVERED";
  const shipped = states.filter((s) => ["SHIPPED", "IN_TRANSIT", "DELIVERED"].includes(s)).length;
  if (shipped) return shipped === states.length ? "SHIPPED" : "PARTIALLY_SHIPPED";
  if (states.every((s) => ["CANCELLED", "EXPIRED"].includes(s))) return "CANCELLED";
  if (states.some((s) => s === "CANCELLING" || s === "CANCELLED")) return "CANCELLING";
  if (states.includes("EXCEPTION")) return "EXCEPTION";
  return states.every((s) => s === "PLANNED") ? "RESERVED" : "FULFILLING";
}

export function itemProgress(items: Demand[], shipments: Shipment[]) {
  return items.map((item) => {
    const count = (statuses: string[]) =>
      shipments
        .filter((part) => statuses.includes(part.status))
        .reduce((sum, part) => sum + (part.items.find((line) => line.sku === item.sku)?.quantity ?? 0), 0);
    return { ...item, shipped: count(["SHIPPED", "IN_TRANSIT", "DELIVERED"]), delivered: count(["DELIVERED"]) };
  });
}
