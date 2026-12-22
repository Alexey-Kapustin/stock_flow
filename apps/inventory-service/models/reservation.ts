import type {
  FulfillmentAction,
  Reservation,
  ReservationLine,
  ReservationState,
} from "../../../packages/contracts";

export class ReservationViolation extends Error {}

export function requireState(reservation: Reservation, ...allowed: ReservationState[]) {
  if (!allowed.includes(reservation.state)) throw new ReservationViolation("INVALID_RESERVATION_STATE");
}

export function requireWorker(reservation: Reservation, actor: string) {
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
  return demand
    .map(({ sku, quantity }) => ({
      sku,
      quantity:
        quantity -
        lines.filter((line) => line.sku === sku).reduce((sum, line) => sum + line.quantity - line.disputed, 0),
    }))
    .filter((line) => line.quantity > 0);
}
