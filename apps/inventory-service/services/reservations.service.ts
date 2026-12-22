import { conflict, missing } from "@configuration/errors";
import type { FulfillmentAction, Reservation, ReservationLine, ReserveCommand } from "@contracts";
import type { ReservationChange } from "@contracts/events";
import type { ReserveResult } from "@contracts/responses";
import { ReservationViolation } from "@inventory/models/reservation";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { snapshot } from "@inventory/services/snapshot";
import { allocate, allocateLines } from "@inventory/services/stock-selection";
import { release, transition } from "@inventory/services/transitions";
import type { Actor, InventoryTransaction, ReservationRecord, Transition } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";

async function find(tx: InventoryTransaction, merchant: string, order: string, locked = false) {
  const row = await tx.reservation(merchant, order, locked);
  if (!row) throw missing("RESERVATION_NOT_FOUND");
  return row;
}
async function emit(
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
export async function save(
  tx: InventoryTransaction,
  who: Actor,
  key: string,
  row: ReservationRecord,
  next: Transition,
  operationId?: string,
) {
  if (!next.event) throw Error("Missing reservation change");
  const updated = await tx.changeReservation(row.reservationId, next);
  return emit(
    tx,
    who.merchant,
    key,
    updated,
    await tx.reservationLines(updated.reservationId),
    next.event,
    operationId,
  );
}

@Injectable()
export class ReservationsService {
  private readonly ttl = Number(process.env.RESERVATION_TTL_SECONDS ?? 900);
  constructor(@Inject(InventoryRepository) private readonly store: InventoryRepository) {
    if (!Number.isSafeInteger(this.ttl) || this.ttl < 1)
      throw Error("RESERVATION_TTL_SECONDS must be a positive integer");
  }
  lookup(merchant: string, order: string): Promise<Reservation> {
    return this.store.transaction(async (tx) => {
      const row = await find(tx, merchant, order);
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
        return { status: "RESERVED" as const, reservation: await emit(tx, merchant, key, row, items, "created") };
      }),
    );
  }

  execute(who: Actor, orderId: string, key: string, action: FulfillmentAction): Promise<Reservation> {
    async function apply(tx: InventoryTransaction) {
      const initial = await find(tx, who.merchant, orderId);
      if (!initial.confirmed || (initial.planId && action.type === "cancel")) throw conflict("PLAN_REQUIRED");
      if (initial.planId) {
        const group = await tx.lockPlan(who.merchant, initial.planId);
        if (action.type === "claim") {
          if (group.some((r) => r.state === "EXPIRED" || (r.state === "ACTIVE" && r.expired)))
            throw conflict("PLAN_EXPIRED");
          // Once picking starts the whole plan is protected from independent TTL expiry.
          await tx.pinPlan(who.merchant, initial.planId);
        }
      }
      const scope = { merchant: who.merchant, warehouse: initial.warehouseId };
      await tx.lockStock(scope);
      const row = await find(tx, who.merchant, orderId, true);
      const ctx = { ...scope, actor: who.actor, orderId, operation: tx.identify("op") };
      const items = await tx.reservationLines(row.reservationId);
      try {
        const next = await transition(tx, ctx, row, items, action);
        return next.event ? save(tx, who, key, row, next, ctx.operation) : snapshot(row, items);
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

  async expire() {
    for (const { merchant, orderId, warehouse } of await this.store.expired()) {
      await this.store.transaction(async (tx) => {
        const initial = await find(tx, merchant, orderId);
        if (initial.planId) await tx.lockPlan(merchant, initial.planId);
        await tx.lockStock({ merchant, warehouse });
        const row = await find(tx, merchant, orderId, true);
        if (row.state !== "ACTIVE" || !row.expired) return;
        const actor = "expiry-worker";
        await release(
          tx,
          { merchant, warehouse, actor, orderId, operation: tx.identify("op") },
          await tx.reservationLines(row.reservationId),
        );
        await save(tx, { merchant, actor }, row.reservationId, row, { state: "EXPIRED", event: "expired" });
      });
    }
  }
}
