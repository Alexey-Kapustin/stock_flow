import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import {
  invoiceList,
  returnDocument,
  returnList,
  shipmentList,
  transferList,
  transferRow,
} from "@contracts/document-lists";
import { orderList } from "@contracts/order-list";
import { conflictList, recountPage } from "@contracts/warehouse-lists";
import { partialReturn } from "@simulator/network";
import { client, until, untilAvailable } from "@testing/client";

test("split order, offline scans, partial delivery, return and invoice through gateway", async () => {
  const result = await partialReturn(Date.now(), tmpdir());
  expect(result.invoice).toMatchObject({ closed: true, consistent: true, total: 63000 });
  expect(result.invoice.lines).toHaveLength(3);
  const api = client();
  const path = "/v1/invoices/" + result.orderId;
  expect(await api.post<typeof result.invoice>("gateway", path + "/close", "merchant", result.returnId, {})).toEqual(
    result.invoice,
  );
  await expect(client("M-02").get("gateway", path + "/lines")).rejects.toMatchObject({ status: 404 });
  const first = result.shipments[0];
  assert.ok(first);
  await expect(client("M-02").get("gateway", "/v1/shipments/" + first.shipmentId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(api.get("gateway", "/v1/tasks/" + first.taskId, "picker")).rejects.toMatchObject({ status: 404 });
  const search = "?orderId=" + result.orderId;
  const legacy = orderList.parse(await api.get("gateway", "/v1/orders" + search));
  expect(legacy.orders[0]).toMatchObject({
    city: "Москва",
    deliveryType: null,
    estimatedDeliveryAt: null,
    shipmentCount: 2,
  });
  const shipped = shipmentList.parse(await api.get("gateway", "/v1/shipments" + search + "&status=DELIVERED&limit=1"));
  expect(shipped.shipments).toHaveLength(1);
  const next = shipmentList.parse(await api.get("gateway", "/v1/shipments" + search + "&cursor=" + shipped.nextCursor));
  expect(next.nextCursor).toBeNull();
  expect([...shipped.shipments, ...next.shipments].map((s) => s.shipmentId)).toEqual(
    result.shipments.map((s) => s.shipmentId).sort(),
  );
  const s = shipped.shipments[0]!;
  expect(await api.get<unknown>("gateway", "/v1/shipments?trackingNumber=" + s.trackingNumber)).toEqual({
    shipments: [s],
    nextCursor: null,
  });
  expect(await api.get<unknown>("gateway", "/v1/shipments" + search, "packer")).toEqual({
    shipments: [],
    nextCursor: null,
  });
  expect(await client("M-01", s.warehouseId).get<unknown>("gateway", "/v1/shipments" + search, "packer")).toEqual({
    shipments: [s],
    nextCursor: null,
  });
  const returns = returnList.parse(await api.get("gateway", "/v1/returns" + search + "&status=RESTOCK&sku=MS-01"));
  expect(returns.returns.map((r) => r.returnId)).toEqual([result.returnId]);
  const detail = "/v1/returns/" + result.returnId;
  expect(returnDocument.parse(await api.get("gateway", detail))).toEqual(returns.returns[0]!);
  expect(await client("M-01", first.warehouseId).get<unknown>("gateway", detail, "receiver")).toEqual(
    returns.returns[0]!,
  );
  await expect(api.get("gateway", detail, "receiver")).rejects.toMatchObject({ status: 404 });
  expect(await api.get<unknown>("gateway", "/v1/returns" + search, "receiver")).toEqual({
    returns: [],
    nextCursor: null,
  });
  const bill = invoiceList.parse(await api.get("gateway", "/v1/invoices" + search + "&closed=true"));
  expect(bill.invoices).toEqual([
    { invoiceId: result.orderId, orderId: result.orderId, closed: true, total: 63000, currency: "RUB", lineCount: 3 },
  ]);
  expect(await api.get<unknown>("gateway", "/v1/invoices" + search + "&closed=false")).toEqual({
    invoices: [],
    nextCursor: null,
  });
  for (const name of ["invoices", "returns", "shipments"]) {
    expect(await client("M-02").get<unknown>("gateway", "/v1/" + name + search)).toEqual({
      [name]: [],
      nextCursor: null,
    });
  }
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
  const targets = await a.get<{ warehouseId: string }[]>(
    "gateway",
    "/v1/warehouses/" + from + "/transfer-targets",
    "supervisor",
  );
  expect(targets.map((w) => w.warehouseId)).toEqual([to, "WH-MSK-01"]);
  expect(Object.keys(targets[0]!).sort()).toEqual(["cityId", "name", "warehouseId"]);
  await expect(b.get("gateway", "/v1/warehouses/" + from + "/transfer-targets", "supervisor")).rejects.toMatchObject({
    status: 404,
  });
  const doc = "/v1/transfers/" + transferId;
  expect(transferRow.parse(await a.get("gateway", doc, "supervisor"))).toMatchObject({
    direction: "OUTBOUND",
    status: "IN_TRANSIT",
    receiptIds: [],
  });
  const path = `/v1/transfers/${transferId}/receive`;
  const arrival = await b.post<{ receiptId: string }>("gateway", path, "receiver", lot, { quantity: 18 });
  expect(arrival).toMatchObject({ received: 18, inTransit: 2 });
  expect(await b.post<typeof arrival>("gateway", path, "receiver", lot, { quantity: 18 })).toEqual(arrival);
  await expect(b.post("gateway", path, "receiver", lot + "-extra", { quantity: 3 })).rejects.toMatchObject({
    status: 409,
  });
  const filter = "/v1/transfers?lot=" + lot + "&status=PARTIALLY_RECEIVED&direction=INBOUND";
  expect(await a.get<unknown>("gateway", filter, "supervisor")).toEqual({ transfers: [], nextCursor: null });
  const incoming = transferList.parse(await b.get("gateway", filter, "receiver"));
  expect(incoming.transfers).toHaveLength(1);
  expect(incoming.transfers[0]).toMatchObject({ received: 18, inTransit: 2, receiptIds: [arrival.receiptId] });
  expect(await b.get<unknown>("gateway", doc, "receiver")).toEqual(incoming.transfers[0]!);
  for (const other of [client(), client("M-02", to)]) {
    expect(await other.get<unknown>("gateway", filter, "receiver")).toEqual({ transfers: [], nextCursor: null });
    await expect(other.get("gateway", doc, "receiver")).rejects.toMatchObject({ status: 404 });
  }
  const rows = await a.get<{ lot: string; quantity: number; state: string }[]>("gateway", "/v1/inventory?sku=USB-01");
  const stock = rows.filter((r) => r.lot === lot);
  expect(stock.reduce((sum, r) => sum + r.quantity, 0)).toBe(20);
  expect(stock.find((r) => r.state === "IN_TRANSIT")?.quantity).toBe(2);
  await untilAvailable(
    () =>
      b.post("gateway", `/v1/receipts/${arrival.receiptId}/putaway`, "receiver", lot + "-place", {
        items: [{ ...line, quantity: 18 }],
      }),
    "transfer receipt",
  );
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
  const task = await untilAvailable(
    () =>
      staff.post<import("@contracts").Reservation>("gateway", path + "/claim", "picker", lot, {
        tote: lot,
        offline: true,
      }),
    "offline claim",
  );
  expect(await staff.get("gateway", path + "/route", "picker")).toMatchObject({
    stops: ["START", "B-01-01-01", "DOCK-2"],
  });
  await until(async () => {
    const row = await staff.get<{ status: string }>("gateway", "/v1/orders/" + orderId);
    return row.status === "PICKING" || undefined;
  }, "assigned");
  await staff.post("gateway", `/v1/orders/${orderId}/cancel`, "merchant", lot, {});
  const line = task.lines[0];
  assert.ok(line);
  const result = await staff.post<{ status: string }[]>("gateway", path + "/scans/sync", "picker", lot, {
    assignmentVersion: task.version,
    scans: [{ sequence: 1, scanId: lot, lineId: line.lineId, quantity: 1, location: line.location, barcode: line.sku }],
  });
  expect(result[0]?.status).toBe("CONFLICT");
  const url = "/v1/tasks/conflicts?taskId=TSK-" + orderId + "&scanId=" + lot;
  const conflicts = conflictList.parse(await staff.get("gateway", url, "supervisor"));
  expect(conflicts.conflicts).toHaveLength(1);
  expect(conflicts.conflicts[0]?.payload.scanId).toBe(lot);
  expect(await client("M-02").get<unknown>("gateway", url, "supervisor")).toEqual({ conflicts: [], nextCursor: null });
  const counts = recountPage.parse(
    await staff.get("gateway", "/v1/recounts?orderId=" + orderId + "&lot=" + lot + "&limit=1", "supervisor"),
  );
  expect(counts.recounts[0]).toMatchObject({ lot, warehouse: warehouseId, quantity: 1 });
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
      const tasks = await api.get<{ orderId: string; warehouseId: string; taskId: string }[]>("gateway", "/v1/tasks");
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
  assert.ok(first);
  await expect(
    client("M-02", first.warehouseId).post("gateway", `/v1/tasks/${first.taskId}/claim`, "picker", prefix, {
      tote: prefix,
    }),
  ).rejects.toMatchObject({ status: 409 });
  const moves = await api.get<{ kind: string }[]>("gateway", "/v1/movements?orderId=" + orderId);
  expect(moves.filter((m) => m.kind === "RELEASE")).toHaveLength(2);
}, 60000);
