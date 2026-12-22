import assert from "node:assert/strict";
import { pickingTaskId, type Reservation, warehouseId } from "../../packages/contracts";
import { client, until } from "../../packages/testing/client";
import type { Balance } from "../../tools/warehouse-simulator";

const [mode, runId] = Bun.argv.slice(2);
if (!runId || !["before", "after"].includes(mode)) throw Error("Use before|after with a run ID");
const api = client("M-02");
const sku = "MS-01";
const file = Bun.file(`/tmp/stockflow-outage-${runId}.json`);
const stock = () => api.get<Balance[]>("inventory", `/v1/inventory?warehouseId=${warehouseId}&sku=${sku}`);
const status = (orderId: string) => api.get<{ status: string }>("orders", `/v1/orders/${orderId}`);

if (mode === "before") {
  const expiry = new Date(Date.now() + 120_000).toISOString();
  const receipt = await api.post<{ receiptId: string }>("warehouse", "/v1/receipts", "receiver", runId, {
    warehouseId,
    supplierDocument: runId,
    items: [{ sku, lot: runId, quantity: 1, expiresAt: expiry }],
  });
  await api.post("warehouse", `/v1/receipts/${receipt.receiptId}/putaway`, "receiver", runId, {
    items: [{ sku, lot: runId, location: "B-01-01-01", quantity: 1 }],
  });
  const { orderId } = await api.post<{ orderId: string }>("orders", "/v1/orders", "merchant", runId, {
    warehouseId,
    externalOrderId: runId,
    items: [{ sku, quantity: 1 }],
  });
  await until(
    async () => (await stock()).some((row) => row.lot === runId && row.state === "RESERVED") || undefined,
    "committed reservation",
  );
  assert.equal((await status(orderId)).status, "PENDING");
  await Bun.write(file, JSON.stringify({ orderId }));
  console.log(`Inventory reserved ${orderId} while Kafka was stopped`);
} else {
  const { orderId } = (await file.json()) as { orderId: string };
  await until(async () => (await status(orderId)).status === "RESERVED" || undefined, "reserve projection", 60_000);
  const taskId = pickingTaskId(orderId);
  const tasks = await until(
    async () => {
      const rows = await api.get<(Reservation & { taskId: string })[]>("fulfillment", "/v1/tasks");
      return rows.some((row) => row.taskId === taskId) ? rows : undefined;
    },
    "task projection",
    60_000,
  );
  assert.equal(tasks.filter((task) => task.taskId === taskId).length, 1);
  console.log(`Kafka recovered. Found exactly one picking task for ${orderId}`);
}
