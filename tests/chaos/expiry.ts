import assert from "node:assert/strict";
import { pickingTaskId, warehouseId } from "../../packages/contracts";
import { client, until } from "../../packages/testing/client";
import type { Balance } from "../../tools/warehouse-simulator";

const runId = `expiry-${Date.now()}`;
const api = client("M-02");
const sku = "USB-01";
const location = "B-01-01-01";
const { receiptId } = await api.post<{ receiptId: string }>("warehouse", "/v1/receipts", "receiver", runId, {
  warehouseId,
  supplierDocument: runId,
  items: [{ sku, lot: runId, quantity: 2, expiresAt: new Date(Date.now() + 120_000).toISOString() }],
});
await api.post("warehouse", `/v1/receipts/${receiptId}/putaway`, "receiver", runId, {
  items: [{ sku, lot: runId, quantity: 2, location }],
});

const create = async (label: string) => {
  const externalOrderId = `${runId}-${label}`;
  const order = await api.post<{ orderId: string }>("orders", "/v1/orders", "merchant", externalOrderId, {
    warehouseId,
    externalOrderId,
    items: [{ sku, quantity: 1 }],
  });
  const task = await until(async () => {
    const tasks = await api.get<{ orderId: string; expiresAt: string }[]>("fulfillment", "/v1/tasks");
    return tasks.find((row) => row.orderId === order.orderId);
  }, order.orderId);
  return { ...task, label };
};
const expired = await create("expired");
const racing = await create("race");
await Bun.sleep(Math.max(0, Date.parse(racing.expiresAt) - Date.now() - 10));
const claim = await api
  .post<{ state: string }>(
    "fulfillment",
    `/v1/tasks/${pickingTaskId(racing.orderId)}/claim`,
    "picker",
    `${runId}-race`,
    { tote: `tote-${runId}` },
  )
  .catch((error) => ({ state: error.code as string }));
const state = (orderId: string) =>
  until(async () => {
    const row = await api.get<{ status: string }>("orders", `/v1/orders/${orderId}`);
    return ["PICKING", "EXPIRED"].includes(row.status) ? row.status : undefined;
  }, orderId);
assert.equal(await state(expired.orderId), "EXPIRED");
assert.equal(await state(racing.orderId), claim.state === "PICKING" ? "PICKING" : "EXPIRED");
await assert.rejects(
  api.post("fulfillment", `/v1/tasks/${pickingTaskId(expired.orderId)}/claim`, "picker", expired.orderId, {
    tote: "TOTE-EXPIRED",
  }),
  { status: 409 },
);
const rows = await api.get<Balance[]>("inventory", `/v1/inventory?warehouseId=${warehouseId}&sku=${sku}`);
assert.equal(
  rows.find((row) => row.lot === runId && row.state === "AVAILABLE")?.quantity,
  claim.state === "PICKING" ? 1 : 2,
);
console.log(`Expiry released the abandoned order. The competing claim ended in ${await state(racing.orderId)}`);
