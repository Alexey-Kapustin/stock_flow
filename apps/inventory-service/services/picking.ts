import { conflict } from "@configuration/errors";
import type { FulfillmentAction, ReservationLine } from "@contracts";
import {
  missingDemand,
  remaining,
  requireState,
  requireWorker,
  scanLine,
  shortageLine,
} from "@inventory/models/reservation";
import { allocate, allocateLines } from "@inventory/services/stock-selection";
import {
  type InventoryTransaction,
  type MoveContext,
  point,
  type ReservationRecord,
  type Transition,
} from "@inventory/services/types";

export async function pick(
  tx: InventoryTransaction,
  ctx: MoveContext,
  row: ReservationRecord,
  items: ReservationLine[],
  action: Extract<FulfillmentAction, { type: "claim" | "scan" | "shortage" | "replace" }>,
): Promise<Transition> {
  switch (action.type) {
    case "claim":
      requireState(row, "ACTIVE");
      if (row.expired) throw conflict("RESERVATION_EXPIRED");
      if (await tx.toteInUse(ctx.warehouse, action.tote)) throw conflict("TOTE_IN_USE");
      return { state: "PICKING", event: "picking", worker: ctx.actor, tote: action.tote, offline: action.offline };
    case "scan": {
      requireState(row, "PICKING");
      requireWorker(row, ctx.actor);
      const line = scanLine(items, action);
      await tx.move(
        ctx,
        "PICK",
        { ...line, quantity: action.quantity },
        point(line.location, "RESERVED"),
        point(row.tote!, "PICKED"),
      );
      await tx.increasePicked(line.lineId, action.quantity);
      return items.every((item) => remaining(item) === (item === line ? action.quantity : 0))
        ? { state: "PICKED", event: "picked", lastLocation: line.location }
        : { state: "PICKING", event: "scanned", lastLocation: line.location };
    }
    case "shortage": {
      requireState(row, "PICKING");
      requireWorker(row, ctx.actor);
      const line = shortageLine(items, action.lineId, action.quantity);
      const dispute = { ...line, ...ctx, orderId: row.orderId, quantity: action.quantity };
      await tx.move(ctx, "SHORTAGE", dispute, point(line.location, "RESERVED"), point(line.location, "DISPUTED"));
      await tx.addDispute(dispute, line.lineId);
      const replacement = await allocate(tx, ctx, [{ sku: line.sku, quantity: action.quantity }]);
      if (!replacement) return { state: "EXCEPTION", event: "shortage", lastLocation: line.location };
      await allocateLines(tx, ctx, row.reservationId, replacement);
      return { state: "PICKING", event: "replacement", lastLocation: line.location };
    }
    case "replace": {
      requireState(row, "EXCEPTION");
      const replacement = await allocate(tx, ctx, missingDemand(await tx.demand(row.reservationId), items));
      if (!replacement) throw conflict("REPLACEMENT_UNAVAILABLE");
      await allocateLines(tx, ctx, row.reservationId, replacement);
      return { state: "PICKING", event: "replacement" };
    }
  }
}
