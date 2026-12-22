import type { Reservation, ReservationLine } from "../../../packages/contracts";
import type { ReservationRecord } from "./types";

export function snapshot(row: ReservationRecord, lines: ReservationLine[]): Reservation {
  const { expired: _expired, confirmed: _confirmed, ...rest } = row;
  return { ...rest, lines };
}
