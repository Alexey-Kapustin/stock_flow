import { conflict } from "@configuration/errors";
import type { PlanCommand, Reservation } from "@contracts";
import type { PlanResult } from "@contracts/responses";
import { InventoryRepository } from "@inventory/repositories/inventory.repository";
import { saveReservation } from "@inventory/services/reservation-events";
import { snapshot } from "@inventory/services/snapshot";
import { transition } from "@inventory/services/transitions";
import type { Actor } from "@inventory/services/types";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class PlansService {
  constructor(@Inject(InventoryRepository) private readonly store: InventoryRepository) {}
  settlePlan(who: Actor, key: string, command: PlanCommand): Promise<PlanResult> {
    const { merchant, actor } = who;
    const { action, orderId, planId, parts } = command;
    return this.store.transaction((tx) =>
      tx.once(merchant, "plan-" + action, key, command, async () => {
        const rows = await tx.lockPlan(merchant, planId);
        if (
          rows.some((row) => row.parentId !== orderId || !parts.includes(row.orderId)) ||
          (action !== "rollback" && rows.length !== parts.length)
        )
          throw conflict("PLAN_MISMATCH");
        if (action === "confirm") {
          if (rows.some((row) => row.expired || row.state !== "ACTIVE")) return { expired: true, reservations: [] };
          await tx.confirmPlan(merchant, planId);
          const reservations = await Promise.all(
            rows.map(async (row) => snapshot(row, await tx.reservationLines(row.reservationId))),
          );
          return { expired: false, reservations };
        }
        if (rows.some((row) => row.state === "SHIPPED")) throw conflict("ALREADY_SHIPPED");
        const reservations: Reservation[] = [];
        for (const row of rows) {
          const ctx = {
            merchant,
            actor,
            warehouse: row.warehouseId,
            orderId: row.orderId,
            operation: tx.identify("op"),
          };
          await tx.lockStock(ctx);
          const lines = await tx.reservationLines(row.reservationId);
          if (row.state === "EXPIRED") {
            reservations.push(snapshot(row, lines));
            continue;
          }
          const next = await transition(tx, ctx, row, lines, { type: "cancel" });
          reservations.push(next ? await saveReservation(tx, who, key, row, next) : snapshot(row, lines));
        }
        return { expired: false, reservations };
      }),
    );
  }
}
