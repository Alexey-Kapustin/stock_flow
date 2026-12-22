import { expect, test } from "bun:test";
import { allocate } from "../../algorithms/allocation";
import { packBoxes, valid } from "../../algorithms/bin-packing";
import { route } from "../../apps/api-gateway/services/router";
import { aggregate } from "../../apps/order-service/models/plan";
import { type StepTransaction, step } from "../../apps/order-service/services/coordinator";
import type { Dependencies, Job } from "../../apps/order-service/services/types";
import type { Reservation } from "../../packages/contracts";

const rates = [
  { warehouseId: "MSK", cost: 250, dispatchMinutes: 30, distanceKm: 20 },
  { warehouseId: "TUL", cost: 400, dispatchMinutes: 120, distanceKm: 180 },
  { warehouseId: "KLG", cost: 200, dispatchMinutes: 60, distanceKm: 150 },
];
const stock = rates.flatMap(({ warehouseId }, i) =>
  [
    [10, 5, 0],
    [15, 8, 12],
    [0, 0, 10],
  ][i].map((quantity, j) => ({ warehouseId, sku: "ABC"[j], quantity })),
);
const items = ["A", "B", "C"].map((sku) => ({ sku, quantity: 1 }));
test("cheapest feasible plan, deadline, split restriction and shared SKU", () => {
  expect(allocate({ items }, rates, stock, 0)).toEqual({ cost: 400, parts: [{ warehouseId: "TUL", items }] });
  const shipBy = new Date(90 * 60000).toISOString();
  expect(allocate({ items, shipBy }, rates, stock, 0)?.cost).toBe(450);
  expect(allocate({ items, shipBy, allowSplit: false }, rates, stock, 0)).toBeNull();
  const split = allocate({ items: [{ sku: "C", quantity: 20 }] }, rates, stock, 0);
  expect(split?.parts.map((p) => p.items[0].quantity)).toEqual([10, 10]);
});
test("failed second reservation compensates before replanning and retries a lost reply with the same id", async () => {
  const calls: string[] = [];
  const job: Job = {
    merchant: "M",
    orderId: "O",
    payload: { orderId: "O", items },
    progress: null,
    headers: {},
    attempts: 0,
  };
  let n = 0,
    proposals = 0;
  let lost = true;
  const tx = {
    identify: (prefix: string) => prefix + ++n,
    async progress(_, progress) {
      job.progress = progress;
    },
    async save(_, status) {
      calls.push(status);
      return 1;
    },
    async lock() {
      return undefined;
    },
    async publish(event) {
      calls.push(event.type);
    },
    async finish() {
      calls.push("DONE");
    },
  } satisfies StepTransaction;
  const api: Dependencies = {
    async propose() {
      const proposal = allocate(
        { items },
        proposals++ ? rates : rates.filter((w) => w.warehouseId !== "TUL"),
        stock,
        0,
      );
      return { proposal };
    },
    async reserve(_, command) {
      calls.push(command.orderId);
      if (lost) {
        lost = false;
        throw Error("timeout");
      }
      return { status: command.warehouseId === "MSK" ? "REJECTED" : "RESERVED" };
    },
    async settle(_, cmd) {
      calls.push(cmd.action + cmd.planId);
      return {
        expired: false,
        reservations: cmd.parts.map(
          (orderId) =>
            ({ orderId, state: "ACTIVE", expiresAt: new Date(Date.now() + 10000).toISOString() }) as Reservation,
        ),
      };
    },
    async cancel() {
      throw Error("unexpected");
    },
    retryLog() {},
  };
  await step(tx, api, job);
  await expect(step(tx, api, job)).rejects.toThrow("timeout");
  for (let i = 0; i < 6; i++) await step(tx, api, job);
  expect(calls).toEqual([
    "ALLOCATING",
    "PRT2",
    "PRT2",
    "PRT3",
    "rollbackPLN1",
    "ALLOCATING",
    "PRT5",
    "confirmPLN4",
    "RESERVED",
    "order.plan.ready.v1",
    "DONE",
  ]);
});
test("mixed delivery and packaging", () => {
  expect(aggregate(["DELIVERED", "PICKING"])).toBe("PARTIALLY_SHIPPED");
  const boxes = packBoxes([{ sku: "K", width: 450, depth: 150, height: 40, weight: 800, quantity: 3 }])!;
  expect(boxes).toHaveLength(2);
  expect(boxes.every(valid)).toBe(true);
  expect(valid([boxes[0][0], boxes[0][0]])).toBe(false);
  expect(() => route("/v1/orders/../../internal/plans")).toThrow();
});

test("the last failed plan is released before manual review", async () => {
  const calls: string[] = [];
  const job: Job = {
    merchant: "M",
    orderId: "O",
    payload: { orderId: "O", items },
    headers: {},
    attempts: 0,
    progress: {
      planId: "P3",
      attempt: 3,
      cost: 450,
      phase: "ROLLBACK",
      reserved: 1,
      parts: [
        { partId: "first", warehouseId: "KLG", items: [items[2]] },
        { partId: "second", warehouseId: "MSK", items: items.slice(0, 2) },
      ],
    },
  };
  const unexpected = () => {
    throw Error("unexpected command");
  };
  const api: Dependencies = {
    reserve: unexpected,
    propose: unexpected,
    cancel: unexpected,
    retryLog: unexpected,
    async settle(_, body) {
      calls.push(body.action);
      return { expired: false, reservations: [] };
    },
  };
  await step(
    {
      lock: unexpected,
      identify: unexpected,
      async progress(_, __, outcome) {
        calls.push(outcome!);
      },
      async save(_, status) {
        calls.push(status);
        return 1;
      },
      async publish(event) {
        calls.push(event.type);
      },
      async finish() {
        calls.push("finished");
      },
    },
    api,
    job,
  );
  expect(calls).toEqual(["rollback", "RELEASED", "MANUAL_REVIEW", "order.rejected.v1", "finished"]);
});
