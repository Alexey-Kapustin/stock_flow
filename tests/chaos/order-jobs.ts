import assert from "node:assert/strict";
import type { Db } from "@configuration/database";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processBatch } from "@order/services/coordinator";
import { sql } from "kysely";

export async function verifyOrderJobs(db: Db) {
  const orders = new OrdersRepository(db);
  const items = Array.from({ length: 100 }, (_, i) => ({ sku: "S" + (100 + i), quantity: i + 1 }));
  const ids = await orders.transaction(async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const orderId = await tx.create("M", "hash", { externalOrderId: "batch-" + i, items });
      await tx.schedule(orderId, { orderId, items }, {});
      ids.push(orderId);
    }
    return ids;
  });
  const [first, second] = await Promise.all([orders.claimJobs(2), orders.claimJobs(2)]);
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);
  const claimed = [...first, ...second];
  assert.deepEqual(new Set(claimed.map((job) => job.orderId)), new Set(ids));
  assert.deepEqual(await orders.claimJobs(2), []);
  const [late, failed, ...others] = claimed;
  assert.ok(late && failed);
  assert.deepEqual((await orders.detail("M", late.orderId))?.items, items);


  await sql`update reserve_jobs set next_attempt=now() where lease is not null`.execute(db);
  const unexpected = () => {
    throw Error("Unexpected command");
  };
  const errors: string[] = [];
  await processBatch(
    orders,
    {
      async propose(job) {
        if (job.orderId === failed.orderId) throw Error("timeout");
        if (job.orderId === late.orderId) {
          await sql`update reserve_jobs set next_attempt=now() where order_id=${job.orderId}`.execute(db);
          const [replacement] = await orders.claimJobs(1);
          assert.equal(replacement?.orderId, job.orderId);
        }
        return { proposal: null };
      },
      reserve: unexpected,
      settle: unexpected,
      cancel: unexpected,
      retryLog: (id) => errors.push(id),
    },
    4,
  );
  assert.deepEqual(errors, [failed.orderId]);
  for (const job of others) assert.equal((await orders.detail("M", job.orderId))?.status, "REJECTED");
  assert.equal((await orders.detail("M", late.orderId))?.status, "PENDING");
  const pending = await sql<{ order_id: string; attempts: number; lease: string | null }>`
    select order_id, attempts, lease from reserve_jobs where order_id in (${late.orderId}, ${failed.orderId})
  `.execute(db);
  assert.equal(pending.rows.length, 2);
  assert.ok(pending.rows.find((row) => row.order_id === late.orderId)?.lease);
  assert.deepEqual(
    pending.rows.find((row) => row.order_id === failed.orderId),
    {
      order_id: failed.orderId,
      attempts: 1,
      lease: null,
    },
  );
  console.log("Concurrent batches took distinct jobs, retried one failure and discarded a stale reply");
}
