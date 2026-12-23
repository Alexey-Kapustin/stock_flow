import { expect, test } from "bun:test";
import { orderStatuses, type Reservation } from "@contracts";
import type { Shipment as Tracking } from "@contracts/network";
import { shipment } from "@order/models/plan";
import {
  applyReservation,
  canTransition,
  type OrderState,
  reservationVersion,
  trackShipment,
} from "@order/models/transitions";

const orderId = "O";
const direct: OrderState = { status: "PENDING", version: 0, warehouse: "W", allocation: null, request: null };
const initial: Reservation = {
  orderId,
  warehouseId: "W",
  reservationId: "R",
  version: 1,
  state: "ACTIVE",
  expiresAt: "2026-01-01T00:00:00Z",
  carrier: null,
  worker: null,
  tote: null,
  lines: [],
};
const tracking: Tracking = {
  orderId,
  warehouseId: "W",
  reservationId: "R",
  shipmentId: "SHP-O",
  carrier: "carrier",
  status: "IN_TRANSIT",
  trackingNumber: "T",
  lines: [],
};

test("terminal order states cannot be reopened by late commands or events", () => {
  for (const status of orderStatuses.options) {
    for (const terminal of ["CANCELLED", "REJECTED", "EXPIRED", "DELIVERED"] as const) {
      expect(canTransition(terminal, status)).toBeFalse();
    }
  }
  expect(canTransition("PACKED", "PICKING")).toBeFalse();
  expect(canTransition("SHIPPED", "CANCELLED")).toBeFalse();
  expect(canTransition("CANCELLING", "SHIPPED")).toBeFalse();
  expect(canTransition("PARTIALLY_SHIPPED", "FULFILLING")).toBeFalse();
});

test("snapshot gaps, scan progress and recovery from shortages are valid", () => {
  expect(canTransition("PENDING", "PACKED")).toBeTrue();
  expect(canTransition("PICKING", "PICKING")).toBeTrue();
  expect(canTransition("EXCEPTION", "PICKING")).toBeTrue();
  expect(canTransition("EXCEPTION", "FULFILLING")).toBeTrue();
  expect(canTransition("PARTIALLY_SHIPPED", "DELIVERED")).toBeTrue();
  const review: OrderState = { ...direct, status: "MANUAL_REVIEW", version: 1 };
  expect(reservationVersion(review, initial)).toBe(0);
  expect(applyReservation(review, orderId, initial)?.status).toBe("RESERVED");
});

test("early carrier reports survive stale reservation events and duplicate tracking", () => {
  const transit = trackShipment(direct, orderId, tracking);
  expect(transit?.status).toBe("SHIPPED");
  const row = { ...direct, ...transit };
  expect(applyReservation(row, orderId, initial)).toBeUndefined();
  expect(trackShipment(row, orderId, tracking)).toBeUndefined();
  expect(trackShipment(row, orderId, { ...tracking, reservationId: "other", status: "DELIVERED" })).toBeUndefined();
  const delivered = trackShipment(row, orderId, { ...tracking, status: "DELIVERED" });
  expect(delivered?.status).toBe("DELIVERED");
  expect(trackShipment({ ...row, ...delivered }, orderId, tracking)).toBeUndefined();
  expect(row.allocation?.shipments[0]?.status).toBe("IN_TRANSIT");
});

test("split projections ignore superseded plans and keep rollback tied to the current plan", () => {
  const part = { partId: "P", warehouseId: "W", items: [{ sku: "SKU", quantity: 1 }] };
  const source = { ...initial, orderId: "P", parentId: orderId, planId: "plan" };
  const row: OrderState = {
    ...direct,
    warehouse: null,
    status: "RESERVED",
    allocation: { planId: "plan", cost: 5, attempt: 2, shipments: [shipment(part, source)] },
  };
  const expired: Reservation = { ...source, state: "EXPIRED", version: 2 };
  expect(applyReservation(row, orderId, { ...expired, planId: "superseded" })).toBeUndefined();
  expect(applyReservation(row, orderId, source)).toBeUndefined();
  expect(applyReservation(row, orderId, expired)).toEqual({
    status: "ALLOCATING",
    allocation: null,
    rollback: { planId: "plan", cost: 5, attempt: 2, phase: "ROLLBACK", reserved: 1, parts: [part] },
  });
  expect(row.allocation?.shipments[0]?.status).toBe("PLANNED");
});
