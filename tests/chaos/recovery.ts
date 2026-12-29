import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { ClosedInvoiceEntity } from "@billing/entities/closed-invoice.entity";
import { InvoiceLineEntity } from "@billing/entities/invoice-line.entity";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { InvoicesService } from "@billing/services/invoices.service";
import { database, migrate, once, type Tx } from "@configuration/database";
import { DocumentEntity } from "@configuration/document.entity";
import { Failure } from "@configuration/errors";
import { reservation } from "@contracts";
import { LotEntity } from "@inventory/entities/lot.entity";
import { ReservationEntity } from "@inventory/entities/reservation.entity";
import { ReservationLineEntity } from "@inventory/entities/reservation-line.entity";
import { StockBalanceEntity } from "@inventory/entities/stock-balance.entity";
import { StockDisputeEntity } from "@inventory/entities/stock-dispute.entity";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { InboxService } from "@messaging/inbox.service";
import { InboxStore } from "@messaging/inbox.store";
import { snapshotEvent } from "@messaging/reservation";
import { OutboxInbox, OutboxStorage } from "@nestjs/outbox";
import { OrderEntity } from "@order/entities/order.entity";
import { OrderLineEntity } from "@order/entities/order-line.entity";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processBatch } from "@order/services/coordinator";
import { OrderEventsService } from "@order/services/events.service";
import { reconcileOrders } from "@order/workers/reconciliation";
import { ScanConflictEntity } from "@picking/entities/scan-conflict.entity";
import { TaskEntity } from "@picking/entities/task.entity";
import { TasksRepository } from "@picking/repositories/tasks.repository";
import { OperationJobs } from "@resilience/jobs";
import { Pool } from "pg";
import type { MigrationInterface, QueryRunner } from "typeorm";
import { verifyCancellation } from "./order-cancellation";
import { verifyOrderJobs } from "./order-jobs";
import { verifyOutboxBatch } from "./outbox-batch";
import { verifyStockAudit } from "./stock-audit";

const connectionString = process.env.VERIFICATION_DATABASE_URL;
if (!connectionString) throw Error("Run only against a verification database");
const schema = "recovery_" + randomUUID().replaceAll("-", "");
const admin = new Pool({ connectionString });
await admin.query("create schema " + schema);
let failMigration = true;
class VerifyHistory1800000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query("create table effects(id text)");
    if (failMigration) throw new Error("migration interrupted");
  }
  async down(runner: QueryRunner) {
    await runner.query("drop table effects");
  }
}

const db = database({
  url: connectionString,
  schema,
  entities: [
    DocumentEntity,
    OrderLineEntity,
    OrderEntity,
    ScanConflictEntity,
    TaskEntity,
    LotEntity,
    ReservationLineEntity,
    ReservationEntity,
    StockBalanceEntity,
    StockDisputeEntity,
    ClosedInvoiceEntity,
    InvoiceLineEntity,
  ],
  migrations: [VerifyHistory1800000000000],
});
try {
  await db.initialize();
  const directory = join(import.meta.dir, "../../apps/packing-service/migrations");
  await assert.rejects(migrate(db, directory), /migration interrupted/);
  const tables = await db.sql`select table_name from information_schema.tables where table_schema = ${schema}`;
  assert.deepEqual(tables, [], "Legacy SQL and TypeORM migrations must roll back together");
  failMigration = false;
  await Promise.all([migrate(db, directory), migrate(db, directory)]);
  assert.equal((await db.sql`select * from typeorm_migrations`).length, 1);
  assert.equal((await db.sql`select * from schema_migrations`).length, 3);
  await verifyOutboxBatch(db);
  const effects = async () => (await db.sql<{ id: string }[]>`select id from effects order by id`).map((r) => r.id);
  const register = (jobs: OperationJobs, fail: boolean) =>
    jobs.define("local", async (payload: { n: number }) => {
      const result = await db.transaction((tx) =>
        once(tx, "M", "remote", "fixed", payload, async () => {
          await tx.sql`insert into effects values ('movement')`;
          return payload;
        }),
      );
      if (fail) throw new Failure(503, "LOST_RESPONSE");
      return async (tx: Tx) => {
        await tx.sql`insert into effects values ('document')`;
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
  await db.sql`update operation_jobs set next_attempt=now()`;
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
  // This isolated test only registers the database inbox. It never uses the package relay.
  const storage = new OutboxStorage({ relay: { enabled: false }, allowInMemoryStorage: true });
  const store = new InboxStore(db, "test", storage);
  assert.equal(storage.inbox, store);
  const inbox = new InboxService(
    {
      async handle(tx) {
        await tx.sql`insert into effects values ('event')`;
        if (fail) throw new Failure(503, "TEMPORARY");
      },
    },
    db,
    "test",
    new OutboxInbox(storage),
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
    await db.sql`update deferred_events set next_attempt=now()`;
    await inbox.retryDue();
  };
  await db.sql`update deferred_events set attempts=11`;
  await retry();
  assert.equal((await db.sql`select * from dead_letters where replayed_at is null`).length, 1);
  fail = false;
  await retry();
  await inbox.deliver(delivery);
  assert.deepEqual(await effects(), ["document", "event", "movement"]);
  assert.equal((await db.sql`select * from dead_letters where replayed_at is null`).length, 0);
  await inbox.deliver({ ...delivery, raw: JSON.stringify({ ...event, eventId: "bad", data: {} }) });
  assert.equal((await db.sql`select * from dead_letters where id='bad'`).length, 1);
  assert.equal((await db.sql`select * from deferred_events`).length, 0);
  console.log("Transient handler failure rolled back, late retry succeeded once, invalid payload quarantined");

  await migrate(db, join(import.meta.dir, "../../apps/order-service/migrations"));
  const orders = new OrdersRepository(db);
  const request = { externalOrderId: "ext", items: [{ sku: "SKU", quantity: 1 }] };
  const id = await orders.transaction((tx) => tx.create("M", "hash", request));
  await db.sql`update orders set check_after=now()`;
  await reconcileOrders(db);
  assert.equal((await db.sql`update reserve_jobs set attempts=11 where order_id=${id}`)[1], 1);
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
  await db.transaction((tx) => new OrderEventsService().handle(tx, snapshot));
  assert.equal((await orders.detail("M", direct))?.status, "RESERVED");
  assert.equal((await db.sql`select * from reserve_jobs where order_id=${direct}`).length, 0);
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
  assert.equal((await db.sql`select * from outbox where payload->>'type'='fulfillment.task.changed.v1'`).length, 1);
  await tasks.repair("M", { ...original, version: 2, state: "PICKING" });
  await tasks.repair("M", original);
  assert.equal((await tasks.list("M"))[0]?.snapshot.version, 2);
  console.log("Concurrent repairs created one picking task and stale snapshots were ignored");

  await migrate(db, join(import.meta.dir, "../../apps/inventory-service/migrations"));
  await db.sql`insert into lots(merchant,warehouse,sku,lot) values('M','WH','SKU','L')`;
  await db.sql`insert into stock_balances(merchant,warehouse,sku,lot,location,state,quantity)
    values('M','WH','SKU','L','cell','AVAILABLE',3)`;
  const ledger = new LedgerRepository(db);
  assert.equal((await ledger.availability("M")).length, 1);
  assert.equal(await ledger.audit(), 1);
  assert.equal((await ledger.availability("M")).length, 0);
  assert.equal((await ledger.balances("M"))[0]?.quantity, 3);
  await db.sql`update stock_balances set quantity=0`;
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
  if (db.isInitialized) await db.destroy();
  await admin.query("drop schema " + schema + " cascade");
  await admin.end();
}
