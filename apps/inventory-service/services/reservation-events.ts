import type { ReservationLine } from "@contracts";
import type { ReservationChange } from "@contracts/events";
import { snapshot } from "@inventory/services/snapshot";
import type { Actor, InventoryTransaction, ReservationRecord, Transition } from "@inventory/services/types";

export async function publishReservation(
  tx: InventoryTransaction,
  merchant: string,
  key: string,
  row: ReservationRecord,
  items: ReservationLine[],
  event: ReservationChange,
  operationId?: string,
) {
  const result = snapshot(row, items);
  await tx.publish({
    type: `inventory.${row.confirmed ? "reservation" : "hold"}.${event}.v1`,
    merchantId: merchant,
    aggregateId: row.reservationId,
    aggregateVersion: row.version,
    correlationId: row.parentId ?? row.orderId,
    causationId: key,
    data: { ...result, operationId },
  });
  return result;
}
export async function saveReservation(
  tx: InventoryTransaction,
  who: Actor,
  key: string,
  row: ReservationRecord,
  next: Transition,
  operationId?: string,
) {
  const updated = await tx.changeReservation(row.reservationId, next);
  return publishReservation(
    tx,
    who.merchant,
    key,
    updated,
    await tx.reservationLines(updated.reservationId),
    next.event,
    operationId,
  );
}
