import { conflict, missing } from "@configuration/errors";
import type { FulfillmentAction } from "@contracts";
import type { InventoryTransaction } from "@inventory/services/types";

export async function findReservation(tx: InventoryTransaction, merchant: string, order: string, locked = false) {
  const row = await tx.reservation(merchant, order, locked);
  if (!row) throw missing("RESERVATION_NOT_FOUND");
  return row;
}

export async function lockReservation(
  tx: InventoryTransaction,
  merchant: string,
  orderId: string,
  action: FulfillmentAction["type"] | "expire",
) {
  const { planId, confirmed, warehouseId } = await findReservation(tx, merchant, orderId);
  if (action !== "expire" && (!confirmed || (planId && action === "cancel"))) throw conflict("PLAN_REQUIRED");
  if (planId) {
    const group = await tx.lockPlan(merchant, planId);
    if (action === "claim") {
      if (group.some((r) => r.state === "EXPIRED" || (r.state === "ACTIVE" && r.expired)))
        throw conflict("PLAN_EXPIRED");
      await tx.pinPlan(merchant, planId);
    }
  }
  await tx.lockStock({ merchant, warehouse: warehouseId });
  return findReservation(tx, merchant, orderId, true);
}
