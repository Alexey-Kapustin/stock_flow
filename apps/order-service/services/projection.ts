import { Failure } from "@configuration/errors";
import { type Event, type Reservation, reservation } from "@contracts";
import { orderEvent } from "@order/models/order";
import {
  applyReservation,
  canTransition,
  type OrderChange,
  reservationVersion,
  trackShipment,
} from "@order/models/transitions";
import type { ProjectOrder } from "@order/services/types";

export async function saveStatus(
  tx: Pick<ProjectOrder, "save" | "publish">,
  merchant: string,
  orderId: string,
  causationId: string,
  { status, allocation }: OrderChange,
  reason?: string,
) {
  const version = await tx.save(orderId, status, allocation, reason);
  await tx.publish(
    orderEvent(
      { merchant, orderId, version, causationId },
      { type: "order.status.changed.v1", data: { orderId, status } },
    ),
  );
}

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
  let change: OrderChange | undefined;
  if (tracking) {
    change = trackShipment(row, orderId, event.data);
  } else {
    const source = reservation.parse(event.data);
    const previous = reservationVersion(row, source);
    if (previous === undefined) return;
    const next = await update(event, previous);
    if (!next) return;
    if (next.reservationId !== source.reservationId || next.orderId !== source.orderId)
      throw Error("Reservation snapshot mismatch");
    change = applyReservation(row, orderId, next);
  }
  if (!change || !canTransition(row.status, change.status)) return;
  if (change.rollback) {
    if (await tx.cancellationPending(merchantId, orderId)) throw new Failure(503, "CANCELLATION_PENDING");
    if (!row.request) throw Error("Missing order request for reallocation");
    const { externalOrderId, ...payload } = row.request;
    await tx.schedule(orderId, { ...payload, orderId }, {}, change.rollback);
  }
  await saveStatus(tx, merchantId, orderId, event.eventId, change);
  if (change.status === "SHIPPED" && row.status !== change.status) observe(row.created_at, event.occurredAt);
}
