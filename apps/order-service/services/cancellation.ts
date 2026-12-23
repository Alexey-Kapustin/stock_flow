import { conflict, missing } from "@configuration/errors";
import { type OrderStatus, orderStatus, type PlanCommand, type Reservation } from "@contracts";
import { aggregate, planShipments } from "@order/models/plan";
import { orderProjection } from "@order/repositories/orders.repository";
import { saveStatus } from "@order/services/projection";
import type { Actor, Dependencies, ProjectOrder } from "@order/services/types";
import { jobActor, type OperationJobs } from "@resilience/jobs";

type CancelJob = { who: Actor; orderId: string; key: string; plan?: PlanCommand };
type CancelResult = { orderId: string; status: OrderStatus };

export function defineCancellation(jobs: OperationJobs, api: Pick<Dependencies, "cancel" | "settle">) {
  const submit = jobs.define<CancelJob, CancelResult>("cancel", async ({ who, orderId, key, plan }) => {
    if (!plan) {
      const result = await api.cancel(who, orderId, key);
      return async () => ({ orderId, status: orderStatus(result.state) });
    }
    const { reservations } = await api.settle(who, plan);
    return (tx) => finishPlan(orderProjection(tx), who.merchant, key, plan, reservations);
  });

  return (who: Actor, key: string, orderId: string) =>
    submit(who.merchant, key, orderId, { orderId }, async (tx) => {
      const row = await orderProjection(tx).lock(who.merchant, orderId);
      if (!row || (who.warehouse && who.warehouse !== row.warehouse)) throw missing("ORDER_NOT_FOUND");
      if (["PENDING", "ALLOCATING"].includes(row.status)) throw conflict("RESERVATION_PENDING");
      if (["REJECTED", "MANUAL_REVIEW"].includes(row.status)) throw conflict("ORDER_REJECTED");

      const job = { who: jobActor(who), key, orderId };
      if (row.warehouse) return job;
      if (!row.allocation) throw conflict("RESERVATION_PENDING");
      const { planId, shipments } = row.allocation;
      return { ...job, plan: { orderId, planId, action: "cancel", parts: shipments.map((part) => part.partId) } };
    });
}

async function finishPlan(
  tx: ProjectOrder,
  merchant: string,
  key: string,
  { orderId, planId }: PlanCommand,
  reservations: Reservation[],
): Promise<CancelResult> {
  const row = await tx.lock(merchant, orderId);
  const allocation = row?.allocation;
  if (!allocation || allocation.planId !== planId) throw conflict("CANCELLATION_PLAN_CHANGED");

  const updates = planShipments(allocation.shipments, reservations);
  const shipments = allocation.shipments.map((current, i) => {
    const next = updates[i];
    if (!next || next.reservationId !== current.reservationId) throw Error("Cancellation reservation mismatch");
    if (current.status === "DELIVERED" || current.status === "IN_TRANSIT") return current;
    return next.version > current.version ? next : current;
  });
  const status = aggregate(shipments.map((part) => part.status));
  if (shipments.some((part, i) => part !== allocation.shipments[i])) {
    await saveStatus(tx, merchant, orderId, key, { status, allocation: { ...allocation, shipments } });
  }
  return { orderId, status };
}
