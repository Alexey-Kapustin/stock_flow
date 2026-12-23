import type { FulfillmentAction, Reservation, ReservationLine, ReservationState } from "@contracts";

export class ReservationViolation extends Error {}

export function requireState(reservation: Pick<Reservation, "state">, ...allowed: ReservationState[]) {
  if (!allowed.includes(reservation.state)) throw new ReservationViolation("INVALID_RESERVATION_STATE");
}

export function requireWorker(reservation: Pick<Reservation, "worker">, actor: string) {
  if (reservation.worker !== actor) throw new ReservationViolation("TASK_ASSIGNED_TO_ANOTHER_WORKER");
}

export const remaining = (line: ReservationLine) => line.quantity - line.picked - line.disputed;

export function scanLine(items: ReservationLine[], action: Extract<FulfillmentAction, { type: "scan" }>) {
  const line = items.find((item) => item.lineId === action.lineId);
  if (!line || line.sku !== action.barcode || line.location !== action.location)
    throw new ReservationViolation("SCAN_MISMATCH");
  if (remaining(line) < action.quantity) throw new ReservationViolation("PICK_QUANTITY_EXCEEDED");
  return line;
}

export function shortageLine(items: ReservationLine[], lineId: string, quantity: number) {
  const line = items.find((item) => item.lineId === lineId);
  if (!line || remaining(line) < quantity) throw new ReservationViolation("INVALID_SHORTAGE");
  return line;
}

export function missingDemand(demand: { sku: string; quantity: number }[], lines: ReservationLine[]) {
  const covered = new Map<string, number>();
  for (const line of lines) {
    covered.set(line.sku, (covered.get(line.sku) ?? 0) + line.quantity - line.disputed);
  }
  return demand
    .map(({ sku, quantity }) => ({ sku, quantity: quantity - (covered.get(sku) ?? 0) }))
    .filter((item) => item.quantity > 0);
}
