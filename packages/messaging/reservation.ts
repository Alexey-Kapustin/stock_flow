import { internal } from "@configuration/http";
import { type Event, type Reservation, reservation } from "@contracts";

export async function reservationUpdate(event: Event, previous: number): Promise<Reservation | undefined> {
  if (previous >= event.aggregateVersion) return;
  const snapshot = reservation.parse(event.data);
  if (
    snapshot.reservationId !== event.aggregateId ||
    (snapshot.parentId ?? snapshot.orderId) !== event.correlationId ||
    snapshot.version !== event.aggregateVersion
  )
    throw Error("Inconsistent reservation event");
  if (previous + 1 === event.aggregateVersion) return snapshot;
  const current = await internal(
    reservation,
    "inventory",
    `/internal/reservations/${snapshot.orderId}`,
    event.merchantId,
    "projection-worker",
  );
  if (current.version < event.aggregateVersion) throw Error("Reservation snapshot is behind the event");
  return current;
}
