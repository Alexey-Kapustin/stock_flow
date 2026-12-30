import { type OrderStatus, orderStatus, pickingTaskId, type Reservation, shipmentId } from "@contracts";
import type { Shipment as Tracking } from "@contracts/network";
import type { StoredOrder } from "@order/models/delivery";
import { type Allocation, aggregate, type Progress, type Shipment, shipment } from "@order/models/plan";

const first: OrderStatus[] = ["PENDING", "MANUAL_REVIEW"];
const picking: OrderStatus[] = [...first, "RESERVED", "PICKING", "EXCEPTION"];
const active: OrderStatus[] = [...picking, "PICKED", "PACKED", "FULFILLING"];
const shipping: OrderStatus[] = [...active, "PARTIALLY_SHIPPED", "SHIPPED"];

export const allowedFrom: Record<OrderStatus, OrderStatus[]> = {
  PENDING: [],
  ALLOCATING: ["PENDING", "ALLOCATING", "RESERVED"],
  MANUAL_REVIEW: ["PENDING", "ALLOCATING"],
  REJECTED: ["PENDING", "ALLOCATING"],
  RESERVED: [...first, "ALLOCATING"],
  PICKING: picking,
  EXCEPTION: [...picking, "FULFILLING"],
  PICKED: picking,
  PACKED: [...picking, "PICKED"],
  FULFILLING: ["RESERVED", "EXCEPTION", "FULFILLING"],
  PARTIALLY_SHIPPED: ["RESERVED", "EXCEPTION", "FULFILLING", "PARTIALLY_SHIPPED"],
  SHIPPED: shipping,
  DELIVERED: shipping,
  CANCELLING: [...active, "CANCELLING"],
  CANCELLED: [...active, "CANCELLING"],
  EXPIRED: [...first, "RESERVED"],
};

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return allowedFrom[to].includes(from);
}

export type OrderState = {
  status: OrderStatus;
  version: number;
  warehouse: string | null;
  allocation: Allocation | null;
  request: StoredOrder | null;
};
export type OrderChange = {
  status: OrderStatus;
  allocation: Allocation | null;
  rollback?: Progress;
};

function single(orderId: string, part: Shipment): Allocation {
  return { planId: orderId, attempt: 1, cost: 0, shipments: [part] };
}

function replacePart(allocation: Allocation, next: Shipment) {
  return { ...allocation, shipments: allocation.shipments.map((part) => (part.partId === next.partId ? next : part)) };
}

function combined(allocation: Allocation): OrderChange {
  return { allocation, status: aggregate(allocation.shipments.map((part) => part.status)) };
}

export function trackShipment(row: OrderState, orderId: string, data: Tracking): OrderChange | undefined {
  if (data.orderId !== orderId) throw Error("Tracking order mismatch");
  const { allocation, warehouse } = row;
  const { carrier, status, trackingNumber, reservationId, warehouseId } = data;
  if (!allocation) {
    if (warehouse !== warehouseId || data.shipmentId !== shipmentId(orderId)) return;
    return combined(
      single(orderId, {
        partId: orderId,
        taskId: pickingTaskId(orderId),
        shipmentId: data.shipmentId,
        version: 0,
        items: row.request?.items ?? data.lines,
        warehouseId,
        reservationId,
        carrier,
        status,
        trackingNumber,
      }),
    );
  }
  const part = allocation.shipments.find((p) => p.shipmentId === data.shipmentId);
  if (!part || part.reservationId !== reservationId || part.warehouseId !== warehouseId) return;
  if (part.status === status || part.status === "DELIVERED" || (part.status === "IN_TRANSIT" && status !== "DELIVERED"))
    return;
  if (["CANCELLED", "EXPIRED", "CANCELLING"].includes(part.status)) return;
  return combined(replacePart(allocation, { ...part, carrier, status, trackingNumber }));
}

export function reservationVersion(row: OrderState, source: Reservation) {
  const { allocation, warehouse } = row;
  if (source.planId ? source.planId !== allocation?.planId : warehouse !== source.warehouseId) return;
  const part = allocation?.shipments.find((p) => p.partId === source.orderId);
  if (!part) {
    if (source.planId || allocation) return;
    return first.includes(row.status) ? 0 : row.version;
  }
  if (part.reservationId !== source.reservationId || part.warehouseId !== source.warehouseId) return;
  if (part.status === "IN_TRANSIT" || part.status === "DELIVERED") return;
  return part.version;
}

export function applyReservation(row: OrderState, orderId: string, next: Reservation): OrderChange | undefined {
  if ((next.parentId ?? next.orderId) !== orderId) throw Error("Reservation order mismatch");
  const version = reservationVersion(row, next);
  if (version === undefined || version >= next.version) return;
  if (!next.planId) {
    const items = row.request?.items ?? next.lines.map(({ sku, quantity }) => ({ sku, quantity }));
    const part = shipment({ partId: orderId, warehouseId: next.warehouseId, items }, next);
    return { status: orderStatus(next.state), allocation: single(orderId, part) };
  }
  const { allocation } = row;
  const part = allocation?.shipments.find((p) => p.partId === next.orderId);
  if (!allocation || !part) return;
  const previous = part.status === "PLANNED" ? "RESERVED" : part.status;
  if (previous === "IN_TRANSIT" || !canTransition(previous, orderStatus(next.state))) return;
  const updated = replacePart(allocation, shipment(part, next));
  if (next.state !== "EXPIRED" || row.status !== "RESERVED") return combined(updated);
  const { planId, attempt, cost, shipments } = updated;
  return {
    status: "ALLOCATING",
    allocation: null,
    rollback: {
      planId,
      attempt,
      cost,
      phase: "ROLLBACK",
      reserved: shipments.length,
      parts: shipments.map(({ partId, warehouseId, items }) => ({ partId, warehouseId, items })),
    },
  };
}
