import { type Event, type OrderStatus, orderStatus, type Reservation, reservation } from "@contracts";
import { aggregate, shipment } from "@order/models/plan";
import type { ProjectOrder } from "@order/services/types";

export async function projectOrder(
  tx: ProjectOrder,
  event: Event,
  update: (event: Event, version: number) => Promise<Reservation | undefined>,
  observe: (startedAt: Date, finishedAt: string) => void,
) {
  const tracking = event.type === "shipping.tracking.v1";
  if (!tracking && !event.type.startsWith("inventory.reservation.")) return;
  const { merchantId, correlationId: orderId } = event;
  const row = await tx.lock(merchantId, orderId);
  if (!row) throw Error("Order projection missing");
  let allocation = row.allocation;
  let status: OrderStatus;
  if (tracking) {
    // A pinned legacy order can receive carrier events ahead of its first reservation event.

    const data = event.data;
    const part = allocation?.shipments.find((p) => p.shipmentId === data.shipmentId);
    if (!part && row.warehouse && data.shipmentId === "SHP-" + orderId) {
      allocation = {
        planId: orderId,
        attempt: 1,
        cost: 0,
        shipments: [
          {
            partId: orderId,
            warehouseId: row.warehouse,
            items: row.request?.items ?? data.lines,
            shipmentId: data.shipmentId,
            taskId: "TSK-" + orderId,
            carrier: data.carrier,
            version: 0,
            reservationId: data.reservationId,
            status: data.status,
            trackingNumber: data.trackingNumber,
          },
        ],
      };
    } else {
      if (!part || part.status === "DELIVERED") return;
      part.status = data.status;
      part.carrier = data.carrier;
      part.trackingNumber = data.trackingNumber;
    }
    status = aggregate(allocation!.shipments.map((p) => p.status));
  } else {
    const source = reservation.parse(event.data);
    if (source.planId && source.planId !== allocation?.planId) return;
    const part = allocation?.shipments.find((p) => p.partId === source.orderId);
    if (part && ["IN_TRANSIT", "DELIVERED"].includes(part.status)) return;
    const next = await update(event, part?.version ?? row.version);
    if (!next) return;
    if (!source.planId) {
      status = orderStatus(next.state);
      const items = row.request?.items ?? next.lines.map(({ sku, quantity }) => ({ sku, quantity }));
      const single = shipment({ partId: orderId, warehouseId: next.warehouseId, items }, next);
      allocation = { planId: orderId, attempt: 1, cost: 0, shipments: [single] };
    } else {
      if (!part || !allocation) return;
      Object.assign(part, shipment(part, next));
      if (next.state === "EXPIRED" && row.status === "RESERVED") {
        if (!row.request) throw Error("Missing order request for reallocation");
        const { externalOrderId, ...payload } = row.request;
        await tx.schedule(
          orderId,
          { ...payload, orderId },
          {},
          {
            ...allocation,
            phase: "ROLLBACK",
            reserved: allocation.shipments.length,
            parts: allocation.shipments,
          },
        );
        allocation = null;
        status = "ALLOCATING";
      } else {
        status = aggregate(allocation.shipments.map((p) => p.status));
      }
    }
  }
  if (status === "SHIPPED" && row.status !== status) observe(row.created_at, event.occurredAt);
  const version = await tx.save(orderId, status, allocation);
  await tx.publish({
    type: "order.status.changed.v1",
    merchantId,
    aggregateId: orderId,
    aggregateVersion: version + 1,
    correlationId: orderId,
    causationId: event.eventId,
    data: { orderId, status },
  });
}
