import { expect, test } from "bun:test";
import { operationCharge } from "@billing/services/accrual";
import { requiredRow } from "@configuration/database";
import { readInternalResponse } from "@configuration/http";
import { type Event, envelope } from "@contracts";
import { decodeEvent } from "@contracts/events";
import { operation, type ReserveResult, reserveResult, shipmentResult } from "@contracts/responses";

const metadata = {
  eventId: "evt-1",
  merchantId: "M-01",
  aggregateId: "ORD-1",
  aggregateVersion: 1,
  occurredAt: "2026-01-01T00:00:00Z",
  correlationId: "ORD-1",
  causationId: "cmd-1",
};

test("a required PostgreSQL row cannot silently disappear", () => {
  expect(requiredRow({ rows: [{ expiresAt: null }] })).toEqual({ expiresAt: null });
  expect(() => requiredRow({ rows: [] })).toThrow("Expected a row");
});

test("internal clients distinguish invalid successful responses from business errors", async () => {
  for (const response of [Response.json({ status: "RESERVED" }), new Response("broken")]) {
    await expect(readInternalResponse(reserveResult, response)).rejects.toMatchObject({
      status: 502,
      code: "INVALID_DEPENDENCY_RESPONSE",
    });
  }
  const conflict = Response.json({ code: "PLAN_MISMATCH" }, { status: 409 });
  await expect(readInternalResponse(reserveResult, conflict)).rejects.toMatchObject({
    status: 409,
    code: "PLAN_MISMATCH",
  });
  const rejected: ReserveResult = { status: "REJECTED", reason: "INSUFFICIENT_STOCK" };
  expect(await readInternalResponse(reserveResult, Response.json(rejected))).toEqual(rejected);
});

test("a shipment before dispatch has a reservation state and no delivery status", () => {
  const result = shipmentResult.parse({
    shipmentId: "SHP-1",
    reservationId: "RSV-1",
    orderId: "ORD-1",
    warehouseId: "WH-1",
    expiresAt: metadata.occurredAt,
    state: "ACTIVE",
    version: 1,
    lines: [],
    worker: null,
    tote: null,
    carrier: null,
  });
  expect("status" in result).toBe(false);
  expect(result).toHaveProperty("state", "ACTIVE");
});

test("consumers validate known payloads and tolerate events from newer producers", () => {
  const event: Event = { ...metadata, type: "order.status.changed.v1", data: { orderId: "ORD-1", status: "RESERVED" } };
  expect(decodeEvent(envelope.parse(event))).toEqual(event);
  expect(() => decodeEvent(envelope.parse({ ...event, data: { status: 12 } }))).toThrow();
  expect(decodeEvent(envelope.parse({ ...event, type: "test.barrier.v1" }))).toBeUndefined();
});

test("billing skips quarantine and charges the inspected quantity only", () => {
  const data = {
    orderId: "ORD-1",
    warehouseId: "WH-1",
    returnId: "RET-1",
    operationId: "op-1",
    items: [{ sku: "SKU", quantity: 2, lot: "lot", location: "A" }],
  };
  expect(operation.safeParse({ operationId: "op-1", kind: "QUARANTINE", quantity: 2 }).success).toBe(false);
  expect(
    operationCharge({ ...metadata, type: "inventory.return.received.v1", data: { ...data, action: "QUARANTINE" } }),
  ).toBeUndefined();
  expect(
    operationCharge({ ...metadata, type: "inventory.return.inspected.v1", data: { ...data, action: "RESTOCK" } }),
  ).toMatchObject({ kind: "RESTOCK", quantity: 2, amount: 6000 });
});
