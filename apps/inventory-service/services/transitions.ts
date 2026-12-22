import { shippingLocation, type FulfillmentAction, type ReservationLine } from "../../../packages/contracts";
import { conflict } from "../../../packages/configuration/errors";
import {
  missingDemand,
  remaining,
  requireState,
  requireWorker,
  scanLine,
  shortageLine,
} from "../models/reservation";
import {
  point,
  type InventoryTransaction,
  type MoveContext,
  type ReservationRecord,
  type Transition,
} from "./types";
import { allocate, allocateLines } from "./stock-selection";
import { snapshot } from "./snapshot";

export async function transition(
  tx: InventoryTransaction,
  ctx: MoveContext,
  row: ReservationRecord,
  items: ReservationLine[],
  action: FulfillmentAction,
): Promise<Transition> {
  const current = snapshot(row, items);
  switch (action.type) {
    case "claim":
      requireState(current, "ACTIVE");
      if (row.expired) throw conflict("RESERVATION_EXPIRED");
      if (await tx.toteInUse(ctx.warehouse, action.tote)) throw conflict("TOTE_IN_USE");
      return { state: "PICKING", event: "picking", worker: ctx.actor, tote: action.tote, offline: action.offline };
    case "scan": {
      requireState(current, "PICKING");
      requireWorker(current, ctx.actor);
      const line = scanLine(items, action);
      await tx.move(
        ctx,
        "PICK",
        { ...line, quantity: action.quantity },
        point(line.location, "RESERVED"),
        point(row.tote!, "PICKED"),
      );
      await tx.increasePicked(line.lineId, action.quantity);
      line.picked += action.quantity;
      return items.every((item) => remaining(item) === 0)
        ? { state: "PICKED", event: "picked" }
        : { state: "PICKING", event: "scanned" };
    }
    case "shortage": {
      requireState(current, "PICKING");
      requireWorker(current, ctx.actor);
      const line = shortageLine(items, action.lineId, action.quantity);
      const dispute = { ...line, ...ctx, orderId: row.orderId, quantity: action.quantity };
      await tx.move(ctx, "SHORTAGE", dispute, point(line.location, "RESERVED"), point(line.location, "DISPUTED"));
      await tx.addDispute(dispute, line.lineId);
      const replacement = await allocate(tx, ctx, [{ sku: line.sku, quantity: action.quantity }]);
      if (!replacement) return { state: "EXCEPTION", event: "shortage" };
      await allocateLines(tx, ctx, row.reservationId, replacement);
      return { state: "PICKING", event: "replacement" };
    }
    case "replace": {
      requireState(current, "EXCEPTION");
      const replacement = await allocate(tx, ctx, missingDemand(await tx.demand(row.reservationId), items));
      if (!replacement) throw conflict("REPLACEMENT_UNAVAILABLE");
      await allocateLines(tx, ctx, row.reservationId, replacement);
      return { state: "PICKING", event: "replacement" };
    }
    case "pack":
      requireState(current, "PICKED");
      for (const line of items.filter((item) => item.picked > 0)) {
        await tx.move(
          ctx,
          "PACK",
          { ...line, quantity: line.picked },
          point(row.tote!, "PICKED"),
          point(action.station, "PACKED"),
        );
      }
      return { state: "PACKED", event: "packed" };
    case "dispatch":
      requireState(current, "PACKED");
      for (const line of items.filter((item) => item.picked > 0)) {
        await tx.move(
          ctx,
          "SHIP",
          { ...line, quantity: line.picked },
          point(shippingLocation, "PACKED"),
          point(action.carrier),
        );
      }
      return { state: "SHIPPED", event: "shipped", carrier: action.carrier };
    case "cancel":
      if (row.state === "CANCELLED" || row.state === "CANCELLING") return { state: row.state, event: "" };
      requireState(current, "ACTIVE", "PICKING", "PICKED", "PACKED", "EXCEPTION");
      if (!row.planId && row.state === "ACTIVE" && row.expired) throw conflict("RESERVATION_EXPIRED");
      if (row.offline) {
        // An offline picker may already have these units in a tote. A recount is required.
        for (const line of items) {
          const quantity = remaining(line);
          if (!quantity) continue;
          const dispute = { ...line, ...ctx, orderId: row.orderId, quantity };
          await tx.move(
            ctx,
            "OFFLINE_HOLD",
            dispute,
            point(line.location, "RESERVED"),
            point(line.location, "DISPUTED"),
          );
          await tx.addDispute(dispute, line.lineId);
        }
      } else {
        await release(tx, ctx, items);
      }
      return items.some((item) => item.picked > 0)
        ? { state: "CANCELLING", event: "cancelling" }
        : { state: "CANCELLED", event: "cancelled" };
    case "return": {
      requireState(current, "CANCELLING");
      const packed = await tx.wasPacked(ctx.merchant, row.orderId);
      for (const line of items.filter((item) => item.picked > 0)) {
        await tx.move(
          ctx,
          "RETURN",
          { ...line, quantity: line.picked },
          packed ? point(shippingLocation, "PACKED") : point(row.tote!, "PICKED"),
          point(line.location, "AVAILABLE"),
        );
      }
      return { state: "CANCELLED", event: "cancelled" };
    }
  }
}

export async function release(tx: InventoryTransaction, ctx: MoveContext, items: ReservationLine[]) {
  for (const item of items) {
    const quantity = remaining(item);
    if (quantity)
      await tx.move(
        ctx,
        "RELEASE",
        { ...item, quantity },
        point(item.location, "RESERVED"),
        point(item.location, "AVAILABLE"),
      );
  }
}
