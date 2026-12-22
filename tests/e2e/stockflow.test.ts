import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pickingTaskId, type Reservation, shipmentId, warehouseId } from "@contracts";
import { type Balance, type Movement, simulate } from "@simulator";
import { ApiError, client, type Tenant, until } from "@testing/client";

const run = `e2e-${Date.now()}`;
const bin = "B-01-01-01";
const api = client("M-02");
const status = (orderId: string) => api.get<{ status: string; reason?: string }>("orders", `/v1/orders/${orderId}`);
const stock = (sku: string, merchant: Tenant = "M-02") =>
  client(merchant).get<Balance[]>("inventory", `/v1/inventory?warehouseId=${warehouseId}&sku=${sku}`);
const order = (suffix: string, items: { sku: string; quantity: number }[]) =>
  api.post<{ orderId: string; status: string }>("orders", "/v1/orders", "merchant", `${run}-${suffix}`, {
    externalOrderId: `${run}-${suffix}`,
    warehouseId,
    items,
  });
const placed = async (
  lot: string,
  sku: string,
  quantity: number,
  location = bin,
  merchant: Tenant = "M-02",
  expiresAt?: string,
) => {
  const tenant = client(merchant);
  const { receiptId } = await tenant.post<{ receiptId: string }>(
    "warehouse",
    "/v1/receipts",
    "receiver",
    `${lot}-${sku}`,
    { warehouseId, supplierDocument: `${lot}-${sku}`, items: [{ sku, lot, quantity, expiresAt }] },
  );
  await tenant.post("warehouse", `/v1/receipts/${receiptId}/putaway`, "receiver", `${lot}-${sku}`, {
    items: [{ sku, lot, quantity, location }],
  });
};
const task = (orderId: string) =>
  until(async () => {
    try {
      return await api.get<Reservation>("fulfillment", `/v1/tasks/${pickingTaskId(orderId)}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return;
      throw error;
    }
  }, "task");
const settled = (orderId: string) =>
  until(
    async () => {
      const current = await status(orderId);
      return current.status === "PENDING" ? undefined : current;
    },
    orderId,
    120_000,
  );

test("loss of a scan response and a full retry preserve the journal and the physical model", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stockflow-e2e-"));
  const seed = Date.now();
  const first = await simulate("lost-scan-response", seed, dir);
  const second = await simulate("lost-scan-response", seed, dir);
  expect(second.orderId).toBe(first.orderId);
  expect(second.status).toBe("SHIPPED");
  expect(second.unitsOnHand).toBe(first.unitsOnHand);
  expect(second.differences).toEqual([]);
  expect(second.pickedMovements).toBe(first.pickedMovements);
  await expect(
    client().post(
      "fulfillment",
      `/v1/shipments/${shipmentId(first.orderId)}/dispatch`,
      "packer",
      `repeat-dispatch-${seed}`,
      { carrier: "virtual-carrier" },
    ),
  ).rejects.toMatchObject({ status: 409 });
  const journal = await client().get<Movement[]>("inventory", `/v1/movements?orderId=${first.orderId}`);
  expect(journal.filter((move) => move.kind === "SHIP").reduce((total, move) => total + move.quantity, 0)).toBe(2);
}, 60_000);

test("a missing third line reserves nothing, including stock from another merchant", async () => {
  const lot = `${run}-atomic`;
  await placed(lot, "KB-01", 3);
  await placed(lot, "MS-01", 2);
  await placed(lot, "USB-01", 1, bin, "M-01");
  const items = [
    { sku: "KB-01", quantity: 1 },
    { sku: "MS-01", quantity: 1 },
    { sku: "USB-01", quantity: 1_000_000 },
  ];
  const created = await order("atomic", items);
  expect(await order("atomic", items)).toEqual(created);
  expect(await settled(created.orderId)).toMatchObject({ status: "REJECTED", reason: "INSUFFICIENT_STOCK" });
  expect(await api.get<Movement[]>("inventory", `/v1/movements?orderId=${created.orderId}`)).toEqual([]);
  await expect(order("atomic", [{ sku: "KB-01", quantity: 2 }])).rejects.toMatchObject({ status: 409 });
  await expect(client().get("orders", `/v1/orders/${created.orderId}`)).rejects.toMatchObject({ status: 404 });
  expect((await stock("KB-01")).find((row) => row.lot === lot)?.quantity).toBe(3);
  expect((await stock("USB-01", "M-01")).find((row) => row.lot === lot)?.quantity).toBe(1);
});

test("cancel after picking keeps stock unavailable until the return is confirmed", async () => {
  const lot = `${run}-cancel`;
  await placed(lot, "MS-01", 1, bin, "M-02", new Date(Date.now() + 300_000).toISOString());
  const created = await order("cancel", [{ sku: "MS-01", quantity: 1 }]);
  const { lines } = await task(created.orderId);
  const line = lines[0];
  assert.ok(line);
  const path = `/v1/tasks/${pickingTaskId(created.orderId)}`;
  await api.post("fulfillment", path + "/claim", "picker", lot, { tote: `tote-${lot}` });
  const result = await api.post<Reservation>("fulfillment", path + "/scans", "picker", lot, {
    scanId: lot,
    lineId: line.lineId,
    barcode: line.sku,
    location: line.location,
    quantity: 1,
  });
  expect(result.state).toBe("PICKED");
  expect(await api.post("orders", `/v1/orders/${created.orderId}/cancel`, "merchant", lot, {})).toMatchObject({
    status: "CANCELLING",
  });
  expect((await stock("MS-01")).find((row) => row.lot === line.lot)?.state).toBe("PICKED");
  expect(await api.post("fulfillment", path + "/return", "receiver", lot, {})).toMatchObject({ state: "CANCELLED" });
  expect((await stock("MS-01")).find((row) => row.lot === line.lot)?.state).toBe("AVAILABLE");
});

test("a shortage uses a different location and creates a recount task", async () => {
  const lot = `${run}-shortage`;
  await placed(lot, "KB-01", 1, bin, "M-02", new Date(Date.now() + 300_000).toISOString());
  const created = await order("shortage", [{ sku: "KB-01", quantity: 1 }]);
  const { lines } = await task(created.orderId);
  const [original] = lines;
  assert.ok(original);
  const path = `/v1/tasks/${pickingTaskId(created.orderId)}`;
  await api.post("fulfillment", path + "/claim", "picker", lot, { tote: `tote-${lot}` });
  const result = await api.post<Reservation>("fulfillment", path + "/shortage", "picker", lot, {
    lineId: original.lineId,
    quantity: 1,
  });
  expect(result.state).toBe("PICKING");
  expect(result.lines).toHaveLength(2);
  expect(result.lines.some((line) => line.lot !== original.lot || line.location !== original.location)).toBe(true);
  const recounts = await api.get<{ id: string; orderId: string }[]>("inventory", "/v1/recounts", "supervisor");
  const recount = recounts.find((item) => item.orderId === created.orderId);
  expect(recount).toBeDefined();
  await api.post("inventory", `/v1/recounts/${recount!.id}/complete`, "supervisor", lot, { found: 0 });
  expect(await api.get("inventory", `/v1/inventory/reconcile?warehouseId=${warehouseId}`)).toMatchObject({
    consistent: true,
  });
});

test("concurrent orders cannot reserve more than ten pieces", async () => {
  const lot = `${run}-concurrency`;
  expect((await stock("USB-01")).filter((row) => row.state === "AVAILABLE")).toEqual([]);
  await placed(lot, "USB-01", 10);
  const count = Number(process.env.CONCURRENT_ORDERS ?? 1000);
  const created: string[] = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: 32 }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= count) return;
        created.push((await order(`race-${index}`, [{ sku: "USB-01", quantity: 1 }])).orderId);
      }
    }),
  );
  cursor = 0;
  const results: string[] = [];
  await Promise.all(
    Array.from({ length: 32 }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= created.length) return;
        results.push((await settled(created[index]!)).status);
      }
    }),
  );
  expect(results.filter((result) => result === "RESERVED")).toHaveLength(10);
  expect(results.filter((result) => result === "REJECTED")).toHaveLength(count - 10);
  expect((await stock("USB-01")).filter((row) => row.state === "AVAILABLE")).toEqual([]);
  expect(await api.get("inventory", `/v1/inventory/reconcile?warehouseId=${warehouseId}`)).toMatchObject({
    consistent: true,
  });
}, 180_000);
