import { warehouseRoute } from "@algorithms/pathfinding/warehouse";
import { conflict } from "@configuration/errors";
import { type Reservation, station } from "@contracts";
import type { Navigation, TaskRoute } from "@contracts/layout";

export function pickingRoute(reservation: Reservation, layout: Navigation): TaskRoute {
  if (reservation.warehouseId !== layout.warehouseId) throw conflict("WAREHOUSE_MISMATCH");
  if (!["ACTIVE", "PICKING", "PICKED"].includes(reservation.state)) throw conflict("INVALID_RESERVATION_STATE");
  const pending = new Map<string, TaskRoute["picks"]>();
  for (const { location, lineId, sku, lot, quantity, picked, disputed } of reservation.lines) {
    const remaining = quantity - picked - disputed;
    if (remaining <= 0) continue;
    const group = pending.get(location) ?? [];
    group.push({ location, lineId, sku, lot, quantity: remaining });
    pending.set(location, group);
  }
  const result = warehouseRoute(layout, [...pending.keys()], reservation.lastLocation);
  if (!result) throw conflict("NO_PICKING_ROUTE");
  const { locations, ...route } = result;
  return {
    ...route,
    station: station.parse(route.station),
    reservationVersion: reservation.version,
    picks: locations.flatMap((location) => pending.get(location)!),
  };
}
