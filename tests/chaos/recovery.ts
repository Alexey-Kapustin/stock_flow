import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { InvoicesService } from "@billing/services/invoices.service";
import { migrate, once, type Tx } from "@configuration/database";
import { Failure } from "@configuration/errors";
import { reservation } from "@contracts";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { InboxService } from "@messaging/inbox.service";
import { snapshotEvent } from "@messaging/reservation";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processBatch } from "@order/services/coordinator";
import { OrderEventsService } from "@order/services/events.service";
import { reconcileOrders } from "@order/workers/reconciliation";
import { TasksRepository } from "@picking/repositories/tasks.repository";
import { OperationJobs } from "@resilience/jobs";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { verifyCancellation } from "./order-cancellation";
import { verifyOrderJobs } from "./order-jobs";
import { verifyOutboxBatch } from "./outbox-batch";
import { verifyStockAudit } from "./stock-audit";

const connectionString = process.env.VERIFICATION_DATABASE_URL;
if (!connectionString) throw Error("Run only against a verification database");
const schema = "recovery_" + randomUUID().replaceAll("-", "");
const admin = new Pool({ connectionString });
await admin.query("create schema " + schema);
const db = new Kysely<Record<string, never>>({
  dialect: new PostgresDialect({
    pool: new Pool({ connectionString, options: "-c search_path=" + schema }),
  }),
});
try {
  await migrate(db, join(import.meta.dir, "../../apps/packing-service/migrations"));
  await verifyOutboxBatch(db);
  await sql`create table effects(id text)`.execute(db);
  const effects = async () =>
    (await sql<{ id: string }>`select id from effects order by id`.execute(db)).rows.map((r) => r.id);
  const register = (jobs: OperationJobs, fail: boolean) =>
    jobs.define("local", async (payload: { n: number }) => {
      const result = await db.transaction().execute((tx) =>
        once(tx, "M", "remote", "fixed", payload, async () => {
          await sql`insert into effects values ('movement')`.execute(tx);
          return payload;
        }),
      );
      if (fail) throw new Failure(503, "LOST_RESPONSE");
      return async (tx: Tx) => {
        await sql`insert into effects values ('document')`.execute(tx);
        return result;
      };
    });
  const first = register(new OperationJobs(db), true);
  await assert.rejects(
    first("M", "fixed", "resource", { n: 2 }, async () => ({ n: 2 })),
    /LOST_RESPONSE/,
  );
  assert.deepEqual(await effects(), ["movement"]);
  await assert.rejects(
    first("M", "fixed", "resource", { n: 3 }, async () => ({ n: 3 })),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(
    first("M", "other", "resource", { n: 2 }, async () => ({ n: 2 })),
    /OPERATION_PENDING/,
  );
  const a = new OperationJobs(db),
    b = new OperationJobs(db);
  const repeat = register(a, false);
  register(b, false);
  await sql`update operation_jobs set next_attempt=now()`.execute(db);
  await Promise.all([a.recover(), b.recover()]);
  assert.deepEqual(await effects(), ["document", "movement"]);
  assert.deepEqual(
    await repeat("M", "fixed", "resource", { n: 2 }, async () => {
      throw Error("already completed");
    }),
    { n: 2 },
  );
  console.log("Lost response recovered after worker restart with exactly one movement and document");

  let fail = true;
  const inbox = new InboxService(
    {
      async handle(tx) {
        await sql`insert into effects values ('event')`.execute(tx);
        if (fail) throw new Failure(503, "TEMPORARY");
      },
    },
    db,
    "test",
  );
  const event = {
    eventId: "E1",
    aggregateId: "O",
    correlationId: "O",
    merchantId: "M",
    causationId: "C",
    aggregateVersion: 1,
    type: "order.status.changed.v1",
    occurredAt: new Date().toISOString(),
    data: { orderId: "O", status: "RESERVED" },
  };
  const delivery = { id: "offset-0-1", raw: JSON.stringify(event), headers: {}, attempts: 0 };
  await inbox.deliver(delivery);
  await inbox.deliver(delivery);
  assert.deepEqual(await effects(), ["document", "movement"]);
  const retry = async () => {
    await sql`update deferred_events set next_attempt=now()`.execute(db);
    await inbox.retryDue();
  };
  await sql`update deferred_events set attempts=11`.execute(db);
  await retry();
  assert.equal((await sql`select * from dead_letters where replayed_at is null`.execute(db)).rows.length, 1);
  fail = false;
  await retry();
  await inbox.deliver(delivery);
  assert.deepEqual(await effects(), ["document", "event", "movement"]);
  assert.equal((await sql`select * from dead_letters where replayed_at is null`.execute(db)).rows.length, 0);
  await inbox.deliver({ ...delivery, raw: JSON.stringify({ ...event, eventId: "bad", data: {} }) });
  assert.equal((await sql`select * from dead_letters where id='bad'`.execute(db)).rows.length, 1);
  assert.equal((await sql`select * from deferred_events`.execute(db)).rows.length, 0);
  console.log("Transient handler failure rolled back, late retry succeeded once, invalid payload quarantined");

  await migrate(db, join(import.meta.dir, "../../apps/order-service/migrations"));
  const orders = new OrdersRepository(db);
  const request = { externalOrderId: "ext", items: [{ sku: "SKU", quantity: 1 }] };
  const id = await orders.transaction((tx) => tx.create("M", "hash", request));
  await sql`update orders set check_after=now()`.execute(db);
  await reconcileOrders(db);
  assert.equal((await sql`update reserve_jobs set attempts=11 where order_id=${id}`.execute(db)).numAffectedRows, 1n);
  const down = async () => {
    throw new Failure(503, "DEPENDENCY_DOWN");
  };
  await processBatch(orders, { propose: down, cancel: down, settle: down, reserve: down, retryLog() {} }, 8);
  assert.equal((await orders.detail("M", id))?.status, "MANUAL_REVIEW");
  assert.deepEqual(await orders.claimJobs(8), []);
  const direct = await orders.transaction(async (tx) => {
    const orderId = await tx.create("M", "other", { ...request, externalOrderId: "second", warehouseId: "WH" });
    await tx.schedule(orderId, { orderId, items: request.items, warehouseId: "WH" }, {});
    return orderId;
  });
  const denied = async () => {
    throw new Failure(409, "PERMANENT");
  };
  await processBatch(orders, { propose: down, cancel: down, settle: down, reserve: denied, retryLog() {} }, 8);
  assert.equal((await orders.detail("M", direct))?.status, "MANUAL_REVIEW");
  const snapshot = snapshotEvent("M", {
    orderId: direct,
    warehouseId: "WH",
    reservationId: "R",
    state: "ACTIVE",
    version: 1,
    lines: [],
    expiresAt: new Date(Date.now() + 10000).toISOString(),
    carrier: null,
    tote: null,
    worker: null,
  });
  await db.transaction().execute((tx) => new OrderEventsService().handle(tx, snapshot));
  assert.equal((await orders.detail("M", direct))?.status, "RESERVED");
  assert.equal((await sql`select * from reserve_jobs where order_id=${direct}`.execute(db)).rows.length, 0);
  console.log("Orphan job restored, retry budget enforced, late reservation reconciled");
  await assert.rejects(
    orders.transaction((tx) => tx.save(direct, "REJECTED", null)),
    /Invalid order transition/,
  );
  assert.equal((await orders.detail("M", direct))?.status, "RESERVED");
  await verifyOrderJobs(db);
  await verifyCancellation(db);

  await migrate(db, join(import.meta.dir, "../../apps/picking-service/migrations"));
  const tasks = new TasksRepository(db);
  const original = reservation.parse(snapshot.data);
  await Promise.all([tasks.repair("M", original), tasks.repair("M", original)]);
  assert.equal((await tasks.list("M")).length, 1);
  assert.equal(
    (await sql`select * from outbox where payload->>'type'='fulfillment.task.changed.v1'`.execute(db)).rows.length,
    1,
  );
  await tasks.repair("M", { ...original, version: 2, state: "PICKING" });
  await tasks.repair("M", original);
  assert.equal((await tasks.list("M"))[0]?.snapshot.version, 2);
  console.log("Concurrent repairs created one picking task and stale snapshots were ignored");

  await migrate(db, join(import.meta.dir, "../../apps/inventory-service/migrations"));
  await sql`insert into lots(merchant,warehouse,sku,lot) values('M','WH','SKU','L')`.execute(db);
  await sql`insert into stock_balances(merchant,warehouse,sku,lot,location,state,quantity)
    values('M','WH','SKU','L','cell','AVAILABLE',3)`.execute(db);
  const ledger = new LedgerRepository(db);
  assert.equal((await ledger.availability("M")).length, 1);
  assert.equal(await ledger.audit(), 1);
  assert.equal((await ledger.availability("M")).length, 0);
  assert.equal((await ledger.balances("M"))[0]?.quantity, 3);
  await sql`update stock_balances set quantity=0`.execute(db);
  assert.equal(await ledger.audit(), 0);
  console.log("Disputed stock excluded without changing the physical balance");

  await verifyStockAudit(db);
  await migrate(db, join(import.meta.dir, "../../apps/billing-service/migrations"));
  const invoices = new InvoicesRepository(db);
  const billing = new InvoicesService(invoices, {
    operations: async () => [{ operationId: "ship", kind: "SHIP", quantity: 2 }],
  });
  assert.ok(await billing.repair("M", id));
  assert.ok(await billing.repair("M", id));
  assert.equal((await invoices.lines("M", id)).length, 1);
  assert.equal((await billing.close("M", id, "close")).total, 30000);
  const changed = new InvoicesService(invoices, { operations: async () => [] });
  assert.equal(await changed.repair("M", id), false);
  assert.equal((await invoices.closed("M", id))?.total, 30000);
  console.log("Missing charge restored once and closed invoice preserved");
} finally {
  await db.destroy();
  await admin.query("drop schema " + schema + " cascade");
  await admin.end();
}
