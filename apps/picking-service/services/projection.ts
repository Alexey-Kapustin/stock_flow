import { type Event, type Reservation, readyPlan, reservation } from "@contracts";
import { taskFor } from "@picking/models/task";
import type { Projection } from "@picking/services/types";

export async function projectTask(
  tx: Projection,
  event: Event,
  update: (event: Event, version: number) => Promise<Reservation | undefined>,
) {
  async function save(snapshot: Reservation) {
    const task = taskFor(snapshot);
    await tx.save(event.merchantId, task);
    await tx.publish({
      type: "fulfillment.task.changed.v1",
      merchantId: event.merchantId,
      aggregateId: task.taskId,
      aggregateVersion: snapshot.version,
      correlationId: event.correlationId,
      causationId: event.eventId,
      data: { taskId: task.taskId, shipmentId: task.shipmentId, state: snapshot.state },
    });
  }
  if (event.type === "order.plan.ready.v1") {
    const plan = readyPlan.parse(event.data);
    for (const row of plan.reservations) {
      if (row.planId !== plan.planId || row.parentId !== event.correlationId) throw Error("Invalid plan event");
      const version = await tx.lockVersion(event.merchantId, row.orderId);
      if (version < row.version) await save(row);
    }
    return;
  }
  if (!event.type.startsWith("inventory.reservation.")) return;
  const source = reservation.parse(event.data);
  const previous = await tx.lockVersion(event.merchantId, source.orderId);
  const snapshot = await update(event, previous);
  if (snapshot) await save(snapshot);
}
