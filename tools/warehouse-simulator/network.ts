import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Reservation } from "@contracts";
import { ApiError, client, until } from "@testing/client";

type Part = { taskId: string; shipmentId: string; warehouseId: string; status: string };
type Order = { status: string; planId: string; shipments: Part[] };
type Invoice = { closed: boolean; consistent: boolean; total: number; lines: { kind: string }[] };

export async function partialReturn(seed: number, directory = "runs") {
  if (!Number.isSafeInteger(seed) || seed < 0) throw Error("Invalid seed");
  const prefix = "network-" + seed;
  const sku = "MS-01";
  const api = client();
  const actions: string[] = [];
  await mkdir(directory, { recursive: true });
  const save = (extra: object) =>
    Bun.write(
      join(directory, prefix + ".json"),
      JSON.stringify({ seed, scenario: "partial-return", actions, ...extra }, null, 2),
    );
  try {
    for (const warehouseId of ["WH-TUL-01", "WH-KLG-01"]) {
      const staff = client("M-01", warehouseId);
      const lot = prefix + warehouseId;
      const item = { sku, lot, quantity: 2 };
      const { receiptId } = await staff.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
        warehouseId,
        supplierDocument: lot,
        items: [item],
      });
      await staff.post("gateway", `/v1/receipts/${receiptId}/putaway`, "receiver", lot, {
        items: [{ ...item, location: "A-12-04-03" }],
      });
      actions.push("placed " + lot);
    }
    const { orderId } = await api.post<{ orderId: string }>("gateway", "/v1/orders", "merchant", prefix, {
      externalOrderId: prefix,
      destination: { city: "Москва", pickupPointId: "PVZ-042" },
      allowSplit: true,
      items: [{ sku, quantity: 4 }],
    });
    const path = "/v1/orders/" + orderId;
    const read = () => api.get<Order>("gateway", path);
    const order = await until(async () => {
      const row = await read();
      if (row.status === "REJECTED") throw Error("Order rejected");
      return row.shipments.length ? row : undefined;
    }, "plan");
    if (order.shipments.length !== 2) throw Error("Scenario requires a clean stock of MS-01");
    for (const [index, part] of order.shipments.entries()) {
      const staff = client("M-01", part.warehouseId);
      const key = prefix + "-" + index;
      const task = "/v1/tasks/" + part.taskId;
      const shipment = "/v1/shipments/" + part.shipmentId;
      const claimed = await until(async () => {
        try {
          return await staff.post<Reservation>("gateway", task + "/claim", "picker", key, { tote: key });
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return;
          throw error;
        }
      }, "task ready");
      const scans = claimed.lines.map((l, i) => ({
        sequence: i + 1,
        scanId: key + "-" + i,
        lineId: l.lineId,
        barcode: l.sku,
        location: l.location,
        quantity: l.quantity,
      }));
      const results = await staff.post<{ status: string }[]>("gateway", task + "/scans/sync", "picker", key, {
        assignmentVersion: claimed.version,
        scans,
      });
      if (results.some((r) => r.status !== "ACCEPTED")) throw Error("Scanner conflict");
      await staff.post("gateway", shipment + "/pack", "packer", key, { station: "DOCK-2" });
      await staff.post("gateway", shipment + "/dispatch", "packer", key, { carrier: "virtual-carrier" });
      const event = { carrier: "virtual-carrier", eventId: key, status: "DELIVERED" };
      await staff.post("gateway", shipment + "/tracking", "supervisor", key, event);
      await staff.post("gateway", shipment + "/tracking", "supervisor", key + "-duplicate", event);
      const late = await staff.post<{ status: string }>(
        "gateway",
        shipment + "/tracking",
        "supervisor",
        key + "-late",
        { ...event, eventId: key + "-late", status: "IN_TRANSIT" },
      );
      if (late.status !== "DELIVERED") throw Error("Delivery regressed");
      actions.push("delivered " + part.shipmentId);
      if (index === 0 && order.status !== "DELIVERED")
        await until(async () => (await read()).status === "PARTIALLY_SHIPPED" || undefined, "partial shipment");
    }
    await until(async () => (await read()).status === "DELIVERED" || undefined, "delivery");
    const first = order.shipments[0];
    if (!first) throw Error("No delivered shipment to return");
    const { returnId } = await api.post<{ returnId: string }>("gateway", "/v1/returns", "merchant", prefix, {
      shipmentId: first.shipmentId,
      sku,
      quantity: 1,
    });
    await client("M-01", first.warehouseId).post("gateway", `/v1/returns/${returnId}/inspection`, "receiver", prefix, {
      decision: "RESTOCK",
    });
    actions.push("restocked " + returnId);
    const invoicePath = "/v1/invoices/" + orderId;
    await until(async () => {
      try {
        const bill = await api.get<Invoice>("gateway", invoicePath + "/lines");
        return (bill.consistent && bill.lines.some((l) => l.kind === "RESTOCK")) || undefined;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return;
        throw error;
      }
    }, "invoice reconciliation");
    const invoice = await api.post<Invoice>("gateway", invoicePath + "/close", "merchant", prefix, {});
    for (const part of order.shipments) {
      const result = await api.get<{ consistent: boolean }>(
        "gateway",
        "/v1/inventory/reconcile?warehouseId=" + part.warehouseId,
      );
      if (!result.consistent) throw Error("Stock reconciliation failed");
    }
    const report = {
      orderId,
      planId: order.planId,
      shipments: (await read()).shipments,
      returnId,
      invoice,
      status: "DELIVERED",
    };
    await save(report);
    return report;
  } catch (error) {
    await save({ status: "FAILED", error: String(error) });
    throw error;
  }
}
