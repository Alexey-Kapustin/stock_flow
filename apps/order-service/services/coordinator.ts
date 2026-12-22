import type { EventMessage } from "@contracts/events";
import { type Progress, shipment } from "@order/models/plan";
import type { Dependencies, Job, Orders, OrderTransaction } from "@order/services/types";

const maxAttempts = 3;
export type StepTransaction = Pick<OrderTransaction, "identify" | "save" | "progress" | "lock" | "publish" | "finish">;
export async function step(tx: StepTransaction, api: Dependencies, job: Job) {
  const { orderId, merchant, payload, progress } = job;
  const who = { merchant, actor: "order-worker" };
  const publish = (
    version: number,
    message: Extract<EventMessage, { type: "order.rejected.v1" | "order.plan.ready.v1" }>,
  ) =>
    tx.publish({
      ...message,
      merchantId: merchant,
      aggregateId: orderId,
      aggregateVersion: version + 1,
      correlationId: orderId,
      causationId: progress?.planId ?? orderId,
    });
  async function reject(reason: string, status: "REJECTED" | "MANUAL_REVIEW" = "REJECTED") {
    const version = await tx.save(orderId, status, null, reason);
    await publish(version, { type: "order.rejected.v1", data: { status, reason } });
    await tx.finish(orderId);
  }
  if (payload.warehouseId) {
    const result = await api.reserve(job, { orderId, warehouseId: payload.warehouseId, items: payload.items });
    if (result.status === "REJECTED") return reject(result.reason);
    return tx.finish(orderId);
  }
  if (!progress || progress.phase === "REPLAN") {
    const { items, allowSplit, shipBy, destination } = payload;
    const { proposal } = await api.propose(job, { items, allowSplit, shipBy, destination });
    if (!proposal) return reject("INSUFFICIENT_STOCK");
    const plan: Progress = {
      planId: tx.identify("PLN"),
      attempt: (progress?.attempt ?? 0) + 1,
      cost: proposal.cost,
      parts: proposal.parts.map((part) => ({ ...part, partId: tx.identify("PRT") })),
      phase: "RESERVING",
      reserved: 0,
    };
    await tx.save(orderId, "ALLOCATING", null);
    return tx.progress(orderId, plan);
  }

  const { planId, attempt, parts, cost, reserved } = progress;
  const command = { orderId, planId, parts: parts.map((p) => p.partId) };
  if (progress.phase === "ROLLBACK") {
    await api.settle(who, { ...command, action: "rollback" });
    await tx.progress(orderId, { ...progress, phase: "REPLAN" }, "RELEASED");
    if (attempt >= maxAttempts) return reject("ALLOCATION_RETRIES_EXHAUSTED", "MANUAL_REVIEW");
    return;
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
    return tx.progress(
      orderId,
      result.status === "RESERVED" ? { ...progress, reserved: reserved + 1 } : { ...progress, phase: "ROLLBACK" },
    );
  }
  // Serialize activation with expiry projections. A lost response reuses the plan command.
  await tx.lock(merchant, orderId);
  const { reservations, expired } = await api.settle(who, { ...command, action: "confirm" });
  if (expired || reservations.some((r) => Date.parse(r.expiresAt) <= Date.now())) {
    return tx.progress(orderId, { ...progress, phase: "ROLLBACK" });
  }
  const shipments = parts.map((part) => shipment(part, reservations.find((r) => r.orderId === part.partId)!));
  const version = await tx.save(orderId, "RESERVED", { planId, cost, attempt, shipments });
  await tx.progress(orderId, progress, "READY");
  await publish(version, { type: "order.plan.ready.v1", data: { planId, reservations } });
  await tx.finish(orderId);
}

export function processNext(store: Orders, api: Dependencies) {
  return store.transaction(async (tx) => {
    const job = await tx.nextJob();
    if (!job) return;
    try {
      await step(tx, api, job);
    } catch (error) {
      api.retryLog(job.orderId, String(error));
      await tx.retry(job.orderId, Math.min(60, 2 ** Math.min(job.attempts, 6)));
    }
  });
}
