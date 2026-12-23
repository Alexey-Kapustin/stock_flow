import { saveStatus } from "@order/services/projection";
import { prepareStep } from "@order/services/reservation-step";
import type { ClaimedJob, Dependencies, Orders, OrderTransaction } from "@order/services/types";
import { delayMs, permanent, retryTransaction } from "@resilience/policy";

const maxJobAttempts = 12;

export async function processBatch(store: Orders, api: Dependencies, limit: number) {
  const jobs = await retryTransaction(() => store.claimJobs(limit));
  if (!jobs.length) return;
  const results = await Promise.allSettled(jobs.map((job) => processJob(store, api, job)));
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
}

async function processJob(store: Orders, api: Dependencies, job: ClaimedJob) {
  try {
    const apply = await prepareStep(api, job);
    await withLease(store, job, apply);
  } catch (error) {
    api.retryLog(job.orderId, String(error));
    await withLease(store, job, (tx) => recordFailure(tx, job, error));
  }
}

function withLease(store: Orders, job: ClaimedJob, apply: (tx: OrderTransaction) => Promise<void>) {
  return retryTransaction(() =>
    store.transaction(async (tx) => {
      if (await tx.owns(job.orderId, job.lease)) await apply(tx);
    }),
  );
}

async function recordFailure(tx: OrderTransaction, job: ClaimedJob, error: unknown) {
  const { orderId, merchant, attempts } = job;
  const review = permanent(error) || attempts + 1 >= maxJobAttempts;
  await tx.retry(orderId, review ? null : delayMs(attempts, error) / 1000, String(error));
  if (!review) return;

  const row = await tx.lock(merchant, orderId);
  if (!row || !["PENDING", "ALLOCATING"].includes(row.status)) return tx.finish(orderId);

  const status = "MANUAL_REVIEW";
  await saveStatus(
    tx,
    merchant,
    orderId,
    job.progress?.planId ?? orderId,
    { status, allocation: row.allocation },
    "RESERVATION_OUTCOME_UNKNOWN",
  );
}
