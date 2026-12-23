import { release } from "@inventory/services/release";
import { saveReservation } from "@inventory/services/reservation-events";
import { lockReservation } from "@inventory/services/reservation-lock";
import type { InventoryStore } from "@inventory/services/types";

export async function expireReservations(store: InventoryStore) {
  for (const { merchant, orderId, warehouse } of await store.expired()) {
    await store.transaction(async (tx) => {
      const row = await lockReservation(tx, merchant, orderId, "expire");
      if (row.state !== "ACTIVE" || !row.expired) return;
      const actor = "expiry-worker";
      await release(
        tx,
        { merchant, warehouse, actor, orderId, operation: tx.identify("op") },
        await tx.reservationLines(row.reservationId),
      );
      await saveReservation(tx, { merchant, actor }, row.reservationId, row, { state: "EXPIRED", event: "expired" });
    });
  }
}
