import { conflict } from "@configuration/errors";
import type { FulfillmentAction, Reservation, ReserveCommand } from "@contracts";
import type { ReserveResult } from "@contracts/responses";
import { ReservationViolation } from "@inventory/models/reservation";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { publishReservation, saveReservation } from "@inventory/services/reservation-events";
import { findReservation, lockReservation } from "@inventory/services/reservation-lock";
import { snapshot } from "@inventory/services/snapshot";
import { allocate, allocateLines } from "@inventory/services/stock-selection";
import { transition } from "@inventory/services/transitions";
import type { Actor, InventoryTransaction } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class ReservationsService {
  private readonly ttl = Number(process.env.RESERVATION_TTL_SECONDS ?? 900);
  constructor(@Inject(InventoryRepository) private readonly store: InventoryRepository) {
    if (!Number.isSafeInteger(this.ttl) || this.ttl < 1)
      throw Error("RESERVATION_TTL_SECONDS must be a positive integer");
  }
  lookup(merchant: string, order: string): Promise<Reservation> {
    return this.store.transaction(async (tx) => {
      const row = await findReservation(tx, merchant, order);
      return snapshot(row, await tx.reservationLines(row.reservationId));
    }, true);
  }

  reserve(who: Actor, key: string, body: ReserveCommand): Promise<ReserveResult> {
    const { merchant, actor } = who;
    const scope = { merchant, warehouse: body.warehouseId };
    return this.store.transaction((tx) =>
      tx.once(merchant, "reserve", key, body, async () => {
        if (body.allocation) await tx.lockPlan(merchant, body.allocation.planId);
        await tx.lockStock(scope);
        if (await tx.reservation(merchant, body.orderId)) throw conflict("ORDER_ALREADY_RESERVED");
        const items = await allocate(tx, scope, body.items);
        if (!items) return { status: "REJECTED" as const, reason: "INSUFFICIENT_STOCK" };
        const row = await tx.createReservation(scope, body.orderId, this.ttl, body.allocation);
        for (const item of body.items) await tx.addDemand(row.reservationId, item);
        await allocateLines(
          tx,
          { ...scope, actor, orderId: body.orderId, operation: tx.identify("op") },
          row.reservationId,
          items,
        );
        return {
          status: "RESERVED" as const,
          reservation: await publishReservation(tx, merchant, key, row, items, "created"),
        };
      }),
    );
  }

  execute(who: Actor, orderId: string, key: string, action: FulfillmentAction): Promise<Reservation> {
    async function apply(tx: InventoryTransaction) {
      const row = await lockReservation(tx, who.merchant, orderId, action.type);
      const ctx = {
        merchant: who.merchant,
        warehouse: row.warehouseId,
        actor: who.actor,
        orderId,
        operation: tx.identify("op"),
      };
      const items = await tx.reservationLines(row.reservationId);
      try {
        const next = await transition(tx, ctx, row, items, action);
        return next ? saveReservation(tx, who, key, row, next, ctx.operation) : snapshot(row, items);
      } catch (error) {
        if (error instanceof ReservationViolation) throw conflict(error.message);
        throw error;
      }
    }
    const payload = { orderId, action, actor: who.actor };
    return this.store.transaction((tx) =>
      tx.once(who.merchant, action.type, key, payload, () =>
        action.type === "scan" ? tx.once(who.merchant, "scan-id", action.scanId, payload, () => apply(tx)) : apply(tx),
      ),
    );
  }
}
