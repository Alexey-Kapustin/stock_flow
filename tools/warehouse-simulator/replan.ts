import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { client, until } from "../../packages/testing/client";

type Order = { status: string; planId: string; shipments: { taskId: string }[] };
type Movement = { planId: string; kind: string; quantity: number; warehouseId: string };
type Task = { taskId: string; orderId: string; planId: string };

export async function compete(seed: number, directory = "runs") {
  if (!Number.isSafeInteger(seed) || seed < 0) throw Error("Invalid seed");
  const api = client();
  const prefix = "replan-" + seed;
  await mkdir(directory, { recursive: true });
  // Both orders initially prefer Kaluga + Moscow. Only one can take the Moscow unit.
  for (const [warehouseId, sku, quantity] of [
    ["WH-KLG-01", "DEMO-A", 2],
    ["WH-MSK-01", "DEMO-B", 1],
    ["WH-TUL-01", "DEMO-B", 1],
  ] as const) {
    const staff = client("M-01", warehouseId);
    const lot = prefix + warehouseId;
    const item = { sku, quantity, lot };
    const { receiptId } = await staff.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
      warehouseId,
      supplierDocument: lot,
      items: [item],
    });
    await staff.post("gateway", `/v1/receipts/${receiptId}/putaway`, "receiver", lot, {
      items: [{ ...item, location: "B-01-01-01" }],
    });
  }
  const created = await Promise.all(
    [1, 2].map((n) =>
      api.post<{ orderId: string }>("gateway", "/v1/orders", "merchant", prefix + n, {
        externalOrderId: prefix + n,
        allowSplit: true,
        items: [
          { sku: "DEMO-A", quantity: 1 },
          { sku: "DEMO-B", quantity: 1 },
        ],
      }),
    ),
  );
  const orders = await Promise.all(
    created.map(async ({ orderId }) => {
      const current = await until(async () => {
        const order = await api.get<Order>("gateway", "/v1/orders/" + orderId);
        return ["PENDING", "ALLOCATING"].includes(order.status) ? undefined : order;
      }, orderId);
      if (current.status !== "RESERVED") throw Error("Allocation failed: " + orderId);
      const journal = await api.get<Movement[]>("gateway", "/v1/movements?orderId=" + orderId);
      const obsolete = journal.filter((m) => m.planId !== current.planId);
      const outstanding = obsolete.reduce((sum, m) => sum + (m.kind === "RESERVE" ? m.quantity : -m.quantity), 0);
      if (outstanding !== 0) throw Error("Leaked hold: " + orderId);
      const tasks = await until(async () => {
        const tasks = (await api.get<Task[]>("gateway", "/v1/tasks")).filter((t) => t.orderId === orderId);
        if (tasks.some((t) => t.planId !== current.planId)) throw Error("Obsolete task: " + orderId);
        return tasks.length === current.shipments.length ? tasks : undefined;
      }, "plan tasks");
      return {
        orderId,
        planId: current.planId,
        tasks: tasks.map((t) => t.taskId),
        journal,
        compensated: obsolete.length > 0,
      };
    }),
  );
  const report = {
    scenario: "split-order-replan",
    seed,
    orders,
    compensated: orders.filter((o) => o.compensated).length,
  };
  await Bun.write(join(directory, prefix + ".json"), JSON.stringify(report, null, 2));
  if (!report.compensated) throw Error("Plans did not overlap. Retry on a fresh stand with a new seed.");
  return report;
}
