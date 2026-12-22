import type { Reservation, ReservationLine } from "@contracts";
import type { ReservationRecord } from "@inventory/services/types";

export function snapshot(row: ReservationRecord, lines: ReservationLine[]): Reservation {
  const { expired: _expired, confirmed: _confirmed, ...rest } = row;
  return { ...rest, lines };
}
