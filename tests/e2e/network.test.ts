import { test, expect } from "bun:test";
import { tmpdir } from "node:os";
import { partialReturn } from "../../tools/warehouse-simulator/network";
import { ApiError, client, until } from "../../packages/testing/client";

test("split order, offline scans, partial delivery, return and invoice through gateway", async () => {
  const result = await partialReturn(Date.now(), tmpdir());
  expect(result.invoice).toMatchObject({ closed: true, consistent: true, total: 63000 });
  expect(result.invoice.lines).toHaveLength(3);
  const api = client();
  const path = "/v1/invoices/" + result.orderId;
  expect(
    await api.post<typeof result.invoice>("gateway", path + "/close", "merchant", result.returnId, {}),
  ).toEqual(result.invoice);
  await expect(client("M-02").get("gateway", path + "/lines")).rejects.toMatchObject({ status: 404 });
  const first = result.shipments[0];
  await expect(client("M-02").get("gateway", "/v1/shipments/" + first.shipmentId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(api.get("gateway", "/v1/tasks/" + first.taskId, "picker")).rejects.toMatchObject({ status: 404 });
  const journal = await api.get<{ kind: string }[]>("gateway", "/v1/movements?orderId=" + result.orderId);
  expect(journal.filter((m) => m.kind === "RESTOCK")).toHaveLength(1);
  await expect(
    api.post("gateway", "/v1/returns", "merchant", result.orderId, {
      shipmentId: first.shipmentId,
      sku: "MS-01",
      quantity: 4,
    }),
  ).rejects.toMatchObject({ status: 409 });
}, 60000);

test("20 units dispatched, 18 received, 2 still in transit", async () => {
  const from = "WH-TUL-01",
    to = "WH-KLG-01";
  const a = client("M-01", from),
    b = client("M-01", to);
  const lot = "transfer-" + Date.now();
  const item = { sku: "USB-01", lot, quantity: 20 };
  const { receiptId } = await a.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    warehouseId: from,
    supplierDocument: lot,
    items: [item],
  });
  const line = { ...item, location: "B-01-01-01" };
  await a.post("gateway", `/v1/receipts/${receiptId}/putaway`, "receiver", lot, { items: [line] });
  const { transferId } = await a.post<{ transferId: string }>("gateway", "/v1/transfers", "supervisor", lot, {
    from,
    to,
    ...line,
  });
  const path = `/v1/transfers/${transferId}/receive`;
  const arrival = await b.post<{ receiptId: string }>("gateway", path, "receiver", lot, { quantity: 18 });
  expect(arrival).toMatchObject({ received: 18, inTransit: 2 });
  expect(await b.post<typeof arrival>("gateway", path, "receiver", lot, { quantity: 18 })).toEqual(arrival);
  await expect(b.post("gateway", path, "receiver", lot + "-extra", { quantity: 3 })).rejects.toMatchObject({
    status: 409,
  });
  const rows = await a.get<{ lot: string; quantity: number; state: string }[]>(
    "gateway",
    "/v1/inventory?sku=USB-01",
  );
  const stock = rows.filter((r) => r.lot === lot);
  expect(stock.reduce((sum, r) => sum + r.quantity, 0)).toBe(20);
  expect(stock.find((r) => r.state === "IN_TRANSIT")?.quantity).toBe(2);
  await until(async () => {
    try {
      return await b.post("gateway", `/v1/receipts/${arrival.receiptId}/putaway`, "receiver", lot + "-place", {
        items: [{ ...line, quantity: 18 }],
      });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }, "transfer receipt");
}, 15000);

test("offline cancellation holds disputed units until recount", async () => {
  const warehouseId = "WH-TUL-01";
  const staff = client("M-02", warehouseId);
  const lot = "offline-" + Date.now();
  const item = { sku: "MS-01", quantity: 1, lot };
  const { receiptId } = await staff.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    warehouseId,
    supplierDocument: lot,
    items: [item],
  });
  await staff.post("gateway", `/v1/receipts/${receiptId}/putaway`, "receiver", lot, {
    items: [{ ...item, location: "B-01-01-01" }],
  });
  const { orderId } = await staff.post<{ orderId: string }>("gateway", "/v1/orders", "merchant", lot, {
    warehouseId,
    externalOrderId: lot,
    items: [{ sku: item.sku, quantity: 1 }],
  });
  const path = "/v1/tasks/TSK-" + orderId;
  const task = await until(async () => {
    try {
      return await staff.post<import("../../packages/contracts").Reservation>(
        "gateway",
        path + "/claim",
        "picker",
        lot,
        { tote: lot, offline: true },
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }, "offline claim");
  expect(await staff.get("gateway", path + "/route", "picker")).toMatchObject({
    stops: ["START", "B-01-01-01", "DOCK-2"],
  });
  await until(async () => {
    const row = await staff.get<{ status: string }>("gateway", "/v1/orders/" + orderId);
    return row.status === "PICKING" || undefined;
  }, "assigned");
  await staff.post("gateway", `/v1/orders/${orderId}/cancel`, "merchant", lot, {});
  const line = task.lines[0];
  const result = await staff.post<{ status: string }[]>("gateway", path + "/scans/sync", "picker", lot, {
    assignmentVersion: task.version,
    scans: [
      { sequence: 1, scanId: lot, lineId: line.lineId, quantity: 1, location: line.location, barcode: line.sku },
    ],
  });
  expect(result[0].status).toBe("CONFLICT");
  const stock = await staff.get<{ lot: string; state: string }[]>("gateway", "/v1/inventory", "supervisor");
  expect(stock.find((l) => l.lot === lot)?.state).toBe("DISPUTED");
}, 30000);

test("network cancellation releases every part and forbids late claims", async () => {
  const api = client("M-02");
  const prefix = "cancel-network-" + Date.now();
  const sku = "DEMO-A";
  for (const warehouseId of ["WH-KLG-01", "WH-TUL-01"]) {
    const staff = client("M-02", warehouseId);
    const lot = prefix + warehouseId;
    const item = { sku, quantity: 1, lot };
    const { receiptId } = await staff.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
      warehouseId,
      supplierDocument: lot,
      items: [item],
    });
    await staff.post("gateway", `/v1/receipts/${receiptId}/putaway`, "receiver", lot, {
      items: [{ ...item, location: "B-01-01-01" }],
    });
  }
  const { orderId } = await api.post<{ orderId: string }>("gateway", "/v1/orders", "merchant", prefix, {
    externalOrderId: prefix,
    items: [{ sku, quantity: 2 }],
  });
  const path = "/v1/orders/" + orderId;
  const shipments = await until(
    async () => {
      const tasks = await api.get<{ orderId: string; warehouseId: string; taskId: string }[]>(
        "gateway",
        "/v1/tasks",
      );
      const mine = tasks.filter((t) => t.orderId === orderId);
      return mine.length === 2 ? mine : undefined;
    },
    "network tasks",
    45000,
  );
  expect(await api.post("gateway", path + "/cancel", "merchant", prefix, {})).toMatchObject({
    status: "CANCELLED",
  });
  const [first] = shipments;
  await expect(
    client("M-02", first.warehouseId).post("gateway", `/v1/tasks/${first.taskId}/claim`, "picker", prefix, {
      tote: prefix,
    }),
  ).rejects.toMatchObject({ status: 409 });
  const moves = await api.get<{ kind: string }[]>("gateway", "/v1/movements?orderId=" + orderId);
  expect(moves.filter((m) => m.kind === "RELEASE")).toHaveLength(2);
}, 60000);
