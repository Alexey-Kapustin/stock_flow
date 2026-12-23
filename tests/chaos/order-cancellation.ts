import assert from "node:assert/strict";
import type { Db } from "@configuration/database";
import { Failure } from "@configuration/errors";
import type { Reservation } from "@contracts";
import { snapshotEvent } from "@messaging/reservation";
import { OrderClient } from "@order/clients/order.client";
import { shipment } from "@order/models/plan";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { OrderEventsService } from "@order/services/events.service";
import { OrdersService } from "@order/services/orders.service";
import { OperationJobs } from "@resilience/jobs";
import { sql } from "kysely";

export async function verifyCancellation(db: Db) {
  const store = new OrdersRepository(db);
  const api = new OrderClient();
  const who = { merchant: "M", actor: "alice", token: "secret" };
  const items = [{ sku: "SKU", quantity: 1 }];
  const direct = await store.transaction(async (tx) => {
    const id = await tx.create("M", "hash", { externalOrderId: "direct-cancel", items, warehouseId: "WH" });
    await tx.save(id, "RESERVED", null);
    return id;
  });
  const base: Reservation = {
    orderId: direct,
    reservationId: "R-direct",
    version: 2,
    warehouseId: "WH",
    lines: [],
    state: "CANCELLED",
    expiresAt: new Date().toISOString(),
    worker: null,
    tote: null,
    carrier: null,
  };
  const checkUnlocked = async (id: string) => {
    const result = await sql`select id from orders where id=${id} for update nowait`.execute(db);
    assert.equal(result.rows.length, 1);
  };
  let calls = 0;
  api.cancel = async (actor, id, key) => {
    assert.equal(id, direct);
    assert.equal(key, "cancel-key");
    assert.equal(actor.actor, "alice");
    assert.ok(!("token" in actor));
    await checkUnlocked(id);
    if (++calls === 1) throw new Failure(503, "LOST_RESPONSE");
    return base;
  };
  const original = new OrdersService(store, api, new OperationJobs(db));
  await assert.rejects(original.cancel(who, "cancel-key", direct), /LOST_RESPONSE/);
  const jobs = new OperationJobs(db);
  const service = new OrdersService(store, api, jobs);
  await assert.rejects(service.cancel(who, "other-key", direct), /OPERATION_PENDING/);
  await sql`update operation_jobs set next_attempt=now() where kind='cancel'`.execute(db);
  await jobs.recover();
  assert.deepEqual(await service.cancel(who, "cancel-key", direct), { orderId: direct, status: "CANCELLED" });
  await assert.rejects(service.cancel({ ...who, warehouse: "other" }, "cancel-key", direct), /ORDER_NOT_FOUND/);
  assert.equal(calls, 2);

  const planId = "plan-cancel";
  const part = { partId: "part-cancel", warehouseId: "WH", items };
  const initial: Reservation = {
    ...base,
    orderId: part.partId,
    reservationId: "R-part",
    planId,
    version: 1,
    state: "ACTIVE",
  };
  const orderId = await store.transaction(async (tx) => {
    const id = await tx.create("M", "hash", { externalOrderId: "split-cancel", items });
    await tx.save(id, "RESERVED", { planId, cost: 0, attempt: 1, shipments: [shipment(part, initial)] });
    return id;
  });
  await assert.rejects(service.cancel(who, "cancel-key", orderId), /IDEMPOTENCY_CONFLICT/);
  const event = (reservation: Reservation) =>
    db.transaction().execute((tx) => new OrderEventsService().handle(tx, snapshotEvent("M", reservation)));
  const reply: Reservation = { ...initial, parentId: orderId, version: 2, state: "CANCELLING" };
  let planCalls = 0;
  api.settle = async (_, command) => {
    planCalls++;
    assert.deepEqual(command, { orderId, planId, action: "cancel", parts: [part.partId] });
    await checkUnlocked(orderId);
    await assert.rejects(service.cancel(who, "split", orderId), /OPERATION_PENDING/);
    await assert.rejects(event({ ...reply, state: "EXPIRED" }), /CANCELLATION_PENDING/);
    await event(reply);
    await event({ ...reply, state: "CANCELLED", version: 3 });
    return { expired: false, reservations: [reply] };
  };
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await service.cancel(who, "split", orderId), { orderId, status: "CANCELLED" });
  }
  assert.equal(planCalls, 1);
  assert.equal((await store.detail("M", orderId))?.allocation?.shipments[0]?.version, 3);
  assert.equal((await sql`select position from outbox where message_key=${orderId}`.execute(db)).rows.length, 2);
  console.log("Cancellation released row locks, survived restart and preserved newer inventory events");
}
