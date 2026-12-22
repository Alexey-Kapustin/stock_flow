import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  pickingTaskId,
  quarantineLocation,
  type Reservation,
  shippingLocation,
  warehouseId,
} from "../../packages/contracts";
import { ApiError, client, type Tenant, until } from "../../packages/testing/client";

export type Balance = { sku: string; lot: string; location: string; state: string; quantity: number };
export type Movement = { id: string; kind: string; operationId: string; quantity: number };
type Details = { orderId: string; status: string };
type Task = Reservation & { shipmentId: string };
const inventoryPath = `/v1/inventory?warehouseId=${warehouseId}`;
const reconcilePath = `/v1/inventory/reconcile?warehouseId=${warehouseId}`;

function physicalModel(baseline: Balance[]) {
  const physical = new Map<string, number>();
  function change(location: string, sku: string, lot: string, quantity: number) {
    const key = JSON.stringify([location, sku, lot]);
    const next = (physical.get(key) ?? 0) + quantity;
    if (next < 0) throw Error(`Physical stock underflow at ${key}`);
    if (next) physical.set(key, next);
    else physical.delete(key);
  }
  for (const row of baseline) change(row.location, row.sku, row.lot, row.quantity);
  return { physical, change };
}

export async function simulate(scenario: "single-order" | "lost-scan-response", seed: number, directory = "runs") {
  if (!Number.isSafeInteger(seed) || seed < 0) throw Error("Provide a nonnegative integer seed");
  const prefix = `demo-${scenario}-${seed}`;
  const api = client();
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${prefix}.json`);
  const existing = Bun.file(path);
  const started = Date.now();
  const baseline = (await existing.exists())
    ? ((await existing.json()) as { baseline: Balance[] }).baseline
    : await api.get<Balance[]>("inventory", inventoryPath);
  const actions: { operation: string; elapsedMs: number }[] = [];
  const save = (extra: object) =>
    Bun.write(path, JSON.stringify({ scenario, seed, baseline, actions, ...extra }, null, 2));
  const step = async <T>(operation: string, run: () => Promise<T>) => {
    const start = Date.now();
    try {
      return await run();
    } finally {
      actions.push({ operation, elapsedMs: Date.now() - start });
    }
  };
  await save({ status: "RUNNING" });
  try {
    const world = physicalModel(baseline);
    const sku = "KB-01";
    const lot = prefix;
    const location = "A-12-04-03";
    const tote = `TOTE-${prefix}`;
    const receipt = await step("receive", () =>
      api.post<{ receiptId: string }>("warehouse", "/v1/receipts", "receiver", `${prefix}-receive`, {
        warehouseId,
        supplierDocument: prefix,
        items: [{ sku, lot, quantity: 10, damaged: 1 }],
      }),
    );
    await step("putaway", () =>
      api.post("warehouse", `/v1/receipts/${receipt.receiptId}/putaway`, "receiver", `${prefix}-putaway`, {
        items: [{ sku, lot, location, quantity: 9 }],
      }),
    );
    world.change(location, sku, lot, 9);
    world.change(quarantineLocation, sku, lot, 1);
    const { orderId } = await step("create order", () =>
      api.post<Details>("orders", "/v1/orders", "merchant", `${prefix}-order`, {
        warehouseId,
        externalOrderId: prefix,
        items: [{ sku, quantity: 2 }],
      }),
    );
    const taskId = pickingTaskId(orderId);
    const task = await step("wait for task", () =>
      until(async () => {
        try {
          return await api.get<Task>("fulfillment", `/v1/tasks/${taskId}`);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return;
          throw error;
        }
      }, "picking task"),
    );
    await step("claim", () =>
      api.post("fulfillment", `/v1/tasks/${taskId}/claim`, "picker", `${prefix}-claim`, { tote }),
    );
    for (const [index, line] of task.lines.entries()) {
      world.change(line.location, line.sku, line.lot, -line.quantity);
      world.change(tote, line.sku, line.lot, line.quantity);
      const body = {
        scanId: `${prefix}-scan-${index}`,
        lineId: line.lineId,
        barcode: line.sku,
        location: line.location,
        quantity: line.quantity,
      };
      const path = `/v1/tasks/${taskId}/scans`;
      if (scenario === "lost-scan-response") {
        await step(body.scanId + ": response lost", () =>
          api.loseResponse("fulfillment", path, "picker", `${body.scanId}-first`, body),
        );
      }
      await step(body.scanId, () => api.post("fulfillment", path, "picker", body.scanId, body));
    }
    await step("pack", () =>
      api.post("fulfillment", `/v1/shipments/${task.shipmentId}/pack`, "packer", `${prefix}-pack`, {
        station: shippingLocation,
      }),
    );
    for (const line of task.lines) {
      world.change(tote, line.sku, line.lot, -line.quantity);
      world.change(shippingLocation, line.sku, line.lot, line.quantity);
    }
    await step("dispatch", () =>
      api.post("fulfillment", `/v1/shipments/${task.shipmentId}/dispatch`, "packer", `${prefix}-dispatch`, {
        carrier: "virtual-carrier",
      }),
    );
    for (const line of task.lines) world.change(shippingLocation, line.sku, line.lot, -line.quantity);
    await step("wait for shipping status", () =>
      until(async () => {
        const order = await api.get<Details>("orders", `/v1/orders/${orderId}`);
        return order.status === "SHIPPED" ? order : undefined;
      }, "shipped order"),
    );
    const { consistent } = await api.get<{ consistent: boolean }>("inventory", reconcilePath);
    const journal = await api.get<Movement[]>("inventory", `/v1/movements?orderId=${orderId}`);
    const balances = await api.get<Balance[]>("inventory", inventoryPath);
    const actual = physicalModel(balances).physical;
    const differences = [...new Set([...actual.keys(), ...world.physical.keys()])].flatMap((key) => {
      const counted = world.physical.get(key) ?? 0;
      const recorded = actual.get(key) ?? 0;
      return counted === recorded ? [] : [{ dimensions: JSON.parse(key), counted, recorded }];
    });
    const picks = journal.filter((row) => row.kind === "PICK");
    if (
      !consistent ||
      differences.length ||
      picks.length !== task.lines.length ||
      picks.reduce((sum, row) => sum + row.quantity, 0) !== 2
    ) {
      throw Error(JSON.stringify({ operationId: picks[0]?.operationId, consistent, differences, picks }));
    }
    const report = {
      status: "SHIPPED",
      orderId,
      reconciliation: "consistent",
      differences,
      pickedMovements: picks.length,
      available: balances.filter((row) => row.state === "AVAILABLE").reduce((n, row) => n + row.quantity, 0),
      unitsOnHand: balances.reduce((n, row) => n + row.quantity, 0),
      durationMs: Date.now() - started,
    };
    await save(report);
    return { ...report, report: path };
  } catch (error) {
    await save({ status: "FAILED", error: String(error), lastAction: actions.at(-1)?.operation });
    throw error;
  }
}

export function randomSequence(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export async function load(seed: number, total: number, parallel: number, directory = "runs") {
  if (
    ![seed, total, parallel].every(Number.isSafeInteger) ||
    seed < 0 ||
    total < 1 ||
    parallel < 1 ||
    parallel > 64 ||
    total > 10_000
  )
    throw Error("Invalid load parameters");
  const random = randomSequence(seed);
  const prefix = `load-${seed}-${Date.now()}`;
  const inputs = Array.from({ length: total }, (_, index) => ({
    externalOrderId: `${prefix}-${index}`,
    warehouseId,
    items: [{ sku: "USB-01", quantity: 1 }],
    merchant: random() < 0.5 ? ("M-01" as Tenant) : ("M-02" as Tenant),
  }));
  const start = Date.now();
  const results: { orderId: string; status: string; merchant: Tenant; elapsedMs: number; completedAt: number }[] = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(total, parallel) }, async () => {
      for (;;) {
        const input = inputs[cursor++];
        if (!input) return;
        const { merchant, ...order } = input;
        const api = client(merchant);
        const began = Date.now();
        const { orderId } = await api.post<Details>("orders", "/v1/orders", "merchant", order.externalOrderId, order);
        const result = await until(
          async () => {
            const status = await api.get<Details>("orders", `/v1/orders/${orderId}`);
            return status.status === "PENDING" ? undefined : status;
          },
          orderId,
          120_000,
        );
        results.push({ ...result, merchant, completedAt: Date.now(), elapsedMs: Date.now() - began });
      }
    }),
  );
  const report = {
    seed,
    total,
    parallel,
    durationMs: Date.now() - start,
    inputs,
    results,
    rejected: results.filter((row) => row.status === "REJECTED").length,
    reserved: results.filter((row) => row.status === "RESERVED").length,
    reconciliation: await Promise.all(
      (["M-01", "M-02"] as const).map((merchant) => client(merchant).get("inventory", reconcilePath)),
    ),
  };
  await mkdir(directory, { recursive: true });
  const file = join(directory, `${prefix}.json`);
  await Bun.write(file, JSON.stringify(report, null, 2));
  if (report.reconciliation.some((result) => !(result as { consistent: boolean }).consistent))
    throw Error(`Reconciliation failed. See ${file}`);
  return { report: file, total, rejected: report.rejected, reserved: report.reserved, durationMs: report.durationMs };
}
