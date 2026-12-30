import type { PlanResult } from "@contracts/responses";
import { orderEvent } from "@order/models/order";
import { type Progress, planShipments } from "@order/models/plan";
import type { Dependencies, Job, OrderTransaction } from "@order/services/types";

const maxPlanAttempts = 3;
export type StepTransaction = Pick<OrderTransaction, "identify" | "save" | "progress" | "lock" | "publish" | "finish">;
type ApplyStep = (tx: StepTransaction) => Promise<void>;

export async function prepareStep(api: Dependencies, job: Job): Promise<ApplyStep> {
  const { orderId, merchant, payload, progress } = job;
  if (payload.warehouseId) {
    const result = await api.reserve(job, { orderId, warehouseId: payload.warehouseId, items: payload.items });
    if (result.status === "REJECTED") return (tx) => reject(tx, job, result.reason);
    return (tx) => tx.finish(orderId);
  }

  if (!progress || progress.phase === "REPLAN") {
    const { items, allowSplit, shipBy, destination, deliveryPlan } = payload;
    const { proposal, reason } = await api.propose(job, { items, allowSplit, shipBy, destination, deliveryPlan });
    if (!proposal) return (tx) => reject(tx, job, reason ?? "INSUFFICIENT_STOCK");
    return async (tx) => {
      const plan: Progress = {
        planId: tx.identify("PLN"),
        attempt: (progress?.attempt ?? 0) + 1,
        cost: proposal.cost,
        parts: proposal.parts.map((part) => ({ ...part, partId: tx.identify("PRT") })),
        phase: "RESERVING",
        reserved: 0,
      };
      await tx.save(orderId, "ALLOCATING", null);
      await tx.progress(orderId, plan);
    };
  }

  const { planId, attempt, parts, reserved } = progress;
  const who = { merchant, actor: "order-worker" };
  const command = { orderId, planId, parts: parts.map((part) => part.partId) };
  if (progress.phase === "ROLLBACK") {
    await api.settle(who, { ...command, action: "rollback" });
    return async (tx) => {
      await tx.progress(orderId, { ...progress, phase: "REPLAN" }, "RELEASED");
      if (attempt >= maxPlanAttempts) await reject(tx, job, "ALLOCATION_RETRIES_EXHAUSTED", "MANUAL_REVIEW");
    };
  }

  if (reserved < parts.length) {
    const part = parts[reserved];
    if (!part) throw Error("Invalid reservation progress");
    const result = await api.reserve(job, {
      orderId: part.partId,
      warehouseId: part.warehouseId,
      items: part.items,
      allocation: { parentId: orderId, planId },
    });
    const next: Progress =
      result.status === "RESERVED" ? { ...progress, reserved: reserved + 1 } : { ...progress, phase: "ROLLBACK" };
    return (tx) => tx.progress(orderId, next);
  }

  const result = await api.settle(who, { ...command, action: "confirm" });
  return (tx) => confirm(tx, job, progress, result);
}

async function confirm(tx: StepTransaction, { orderId, merchant }: Job, plan: Progress, result: PlanResult) {
  await tx.lock(merchant, orderId);
  const { reservations, expired } = result;
  if (expired || reservations.some((r) => Date.parse(r.expiresAt) <= Date.now())) {
    return tx.progress(orderId, { ...plan, phase: "ROLLBACK" });
  }
  const { planId, cost, attempt, parts } = plan;
  const shipments = planShipments(parts, reservations);
  const version = await tx.save(orderId, "RESERVED", { planId, cost, attempt, shipments });
  await tx.progress(orderId, plan, "READY");
  await tx.publish(
    orderEvent(
      { merchant, orderId, version, causationId: planId },
      { type: "order.plan.ready.v1", data: { planId, reservations } },
    ),
  );
  await tx.finish(orderId);
}

async function reject(
  tx: StepTransaction,
  { orderId, merchant, progress }: Job,
  reason: string,
  status: "REJECTED" | "MANUAL_REVIEW" = "REJECTED",
) {
  const version = await tx.save(orderId, status, null, reason);
  await tx.publish(
    orderEvent(
      { merchant, orderId, version, causationId: progress?.planId ?? orderId },
      { type: "order.rejected.v1", data: { status, reason } },
    ),
  );
  await tx.finish(orderId);
}
