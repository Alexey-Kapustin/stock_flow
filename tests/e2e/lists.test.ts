import { expect, test } from "bun:test";
import { receiptDetail, receiptList } from "@contracts/document-lists";
import { balancePage, movementPage } from "@contracts/warehouse-lists";
import { client, type Role } from "@testing/client";

test("receipt lines, damaged goods, partial placement and filtered ledger pages share one stock history", async () => {
  const warehouseId = "WH-KLG-01",
    sku = "KB-01",
    lot = "lists-" + Date.now(),
    location = "B-01-02-01";
  const api = client("M-01", warehouseId);
  const { receiptId } = await api.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    warehouseId,
    supplierDocument: lot,
    items: [
      { sku, lot, quantity: 6, expectedQuantity: 7, damaged: 1 },
      { sku: "USB-01", lot: lot + "-empty", quantity: 0, expectedQuantity: 2 },
    ],
  });
  const doc = "/v1/receipts/" + receiptId;
  const payload = { items: [{ sku, lot, location, quantity: 2 }] };
  for (let i = 0; i < 2; i++) await api.post("gateway", doc + "/putaway", "receiver", lot, payload);
  const detail = receiptDetail.parse(await api.get("gateway", doc, "receiver"));
  expect(detail.status).toBe("PARTIALLY_PLACED");
  expect(detail.items[0]).toMatchObject({ expectedQuantity: 7, quantity: 6, damaged: 1, placed: 2, remaining: 3 });
  expect(detail.items[1]).toMatchObject({ expectedQuantity: 2, quantity: 0, placed: 0, remaining: 0 });
  const filter = "/v1/receipts?supplierDocument=" + lot + "&status=PARTIALLY_PLACED&lot=" + lot;
  const results = receiptList.parse(await api.get("gateway", filter + "&sku=" + sku, "supervisor"));
  expect(results.receipts).toHaveLength(1);
  expect(results.receipts[0]).toMatchObject({ receiptId, expectedQuantity: 9, quantity: 6, damaged: 1 });
  expect(await api.get<unknown>("gateway", filter + "&sku=USB-01", "receiver")).toEqual({
    receipts: [],
    nextCursor: null,
  });
  for (const other of [client(), client("M-02", warehouseId)]) {
    await expect(other.get("gateway", doc, "receiver")).rejects.toMatchObject({ status: 404 });
    expect(await other.get<unknown>("gateway", filter, "receiver")).toEqual({ receipts: [], nextCursor: null });
  }
  const stock = "/v1/inventory?sku=" + sku + "&lot=" + lot;
  const rows = balancePage.shape.inventory.parse(await api.get("gateway", stock, "receiver"));
  expect(rows).toHaveLength(3);
  const first = balancePage.parse(await api.get("gateway", stock + "&limit=1", "receiver"));
  const next = balancePage.parse(await api.get("gateway", stock + "&cursor=" + first.nextCursor, "receiver"));
  expect([...first.inventory, ...next.inventory]).toEqual(rows);
  expect(next.nextCursor).toBeNull();
  expect(await api.get<unknown>("gateway", stock + "&state=AVAILABLE&location=" + location, "receiver")).toEqual([
    { warehouseId, sku, lot, location, quantity: 2, state: "AVAILABLE" },
  ]);
  const journal = "/v1/movements?receiptId=" + receiptId;
  const p1 = movementPage.parse(await api.get("gateway", journal + "&limit=2"));
  const p2 = movementPage.parse(await api.get("gateway", journal + "&cursor=" + p1.nextCursor));
  expect([...p1.movements, ...p2.movements].map((m) => m.kind)).toEqual(["RECEIVE", "HOLD", "PUTAWAY"]);
  expect(p2.nextCursor).toBeNull();
  for (const cell of [location, "RECEIVING"]) {
    expect(await api.get<unknown>("gateway", journal + "&kind=PUTAWAY&location=" + cell)).toEqual(p2.movements);
  }
}, 20000);

test("list roles, filter validation and warehouse scope are enforced before reads", async () => {
  const api = client();
  for (const [path, role] of [
    ["orders?limit=0", "picker"],
    ["invoices", "supervisor"],
    ["returns", "packer"],
    ["receipts", "merchant"],
    ["transfers", "merchant"],
    ["tasks/conflicts", "picker"],
    ["shipments", "receiver"],
    ["warehouses/WH-MSK-01/transfer-targets", "receiver"],
  ] as [string, Role][]) {
    await expect(api.get("gateway", "/v1/" + path, role)).rejects.toMatchObject({ status: 403 });
  }
  for (const path of ["inventory", "movements", "tasks", "shipments", "returns", "receipts"]) {
    await expect(api.get("gateway", "/v1/" + path + "?warehouseId=WH-KLG-01", "supervisor")).rejects.toMatchObject({
      status: 404,
    });
  }
  for (const path of [
    "orders?limit=0",
    "orders?limit=101",
    "customers?limit=2.5",
    "orders?status=INVALID",
    "orders?merchant=M-02",
    "orders?createdTo=2026-01-01T00:00:00Z&createdFrom=2026-01-02T00:00:00Z",
    "orders?limit=1&limit=2",
    "orders?createdFrom=0000-01-01T00:00:00Z",
    "movements?createdTo=2026-03-05T05:30:00%2B23:00",
    "inventory?cursor=abc",
    "movements?cursor=9223372036854775808",
    "invoices?closed=no",
    "tasks?state=ACTIVE,invalid",
  ]) {
    await expect(api.get("gateway", "/v1/" + path)).rejects.toMatchObject({ status: 400, code: "INVALID_REQUEST" });
  }
}, 15000);
