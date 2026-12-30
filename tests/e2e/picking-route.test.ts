import { expect, test } from "bun:test";
import { pickingTaskId, type Reservation, shipmentId, warehouseId } from "@contracts";
import { taskRoute, warehouseLayout } from "@contracts/layout";
import { client, untilAvailable } from "@testing/client";

const api = client();
const base = "/v1/warehouses/" + warehouseId;

test("warehouses have addressable racks, physical access nodes and distinct layouts", async () => {
  for (const [id, count] of [
    ["WH-MSK-01", 1152],
    ["WH-TUL-01", 960],
    ["WH-KLG-01", 768],
  ] as const) {
    const layout = warehouseLayout.parse(await api.get("gateway", "/v1/warehouses/" + id));
    const nodes = new Set(layout.nodes.map((n) => n.id));
    const storage = layout.locations.filter((l) => l.kind === "STORAGE");
    expect(storage).toHaveLength(count);
    expect(storage.every((l) => l.accessNode && nodes.has(l.accessNode))).toBe(true);
    expect(storage.find((l) => l.id === "B-01-01-02")?.blocked).toBe(true);
    expect(layout.passages.some((p) => p.oneWay)).toBe(true);
    expect(layout.locations.filter((l) => l.kind === "SHIPPING")).toHaveLength(2);
  }
}, 20000);

test("putaway rejects blocked or undersized bins even if volume is available", async () => {
  const lot = "fit-" + Date.now(),
    item = { sku: "KB-01", lot, quantity: 1 };
  const { receiptId } = await api.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    warehouseId,
    supplierDocument: lot,
    items: [item],
  });
  const place = (location: string) =>
    api.post("gateway", "/v1/receipts/" + receiptId + "/putaway", "receiver", lot + location, {
      items: [{ ...item, location }],
    });
  await expect(place("B-01-01-02")).rejects.toMatchObject({ status: 409, code: "INVALID_STORAGE_LOCATION" });
  await expect(place("B-02-04-04")).rejects.toMatchObject({ status: 409, code: "ITEM_DOES_NOT_FIT" });
  expect(await place("B-02-01-04")).toMatchObject({ status: "PLACED" });
}, 15000);

test("rescan, aisle closure and dispatch use the current position and the actual station", async () => {
  const lot = "route-" + Date.now(),
    sku = "DEMO-B";
  const item = { lot, sku, quantity: 4 };
  const { receiptId } = await api.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    warehouseId,
    supplierDocument: lot,
    items: [{ ...item, expiresAt: new Date(Date.now() + 3600000).toISOString() }],
  });
  const left = "B-01-01-01",
    upper = "B-01-02-01",
    right = "A-12-04-03";
  await api.post("gateway", "/v1/receipts/" + receiptId + "/putaway", "receiver", lot, {
    items: [left, upper, right].map((location) => ({ lot, sku, location, quantity: location === left ? 2 : 1 })),
  });
  const { orderId } = await api.post<{ orderId: string }>("gateway", "/v1/orders", "merchant", lot, {
    warehouseId,
    externalOrderId: lot,
    items: [{ sku, quantity: 4 }],
  });
  const task = "/v1/tasks/" + pickingTaskId(orderId);
  const get = async () => taskRoute.parse(await api.get("gateway", task + "/route", "picker"));
  await untilAvailable(() => api.post("gateway", task + "/claim", "picker", lot, { tote: lot }), "claim");
  const original = await get();
  expect(original.stops).toEqual(["START", left, upper, right, "DOCK-1"]);
  expect(original.distance).toBe(66);
  expect(original.path.flatMap((p) => p.pickLocations)).toEqual([left, upper, right]);
  const scan = (location: string, index: number) => {
    const line = original.picks.find((p) => p.location === location)!;
    const scanId = lot + "-" + index;
    return api.post<Reservation>("gateway", task + "/scans", "picker", scanId, {
      scanId,
      barcode: sku,
      location,
      lineId: line.lineId,
      quantity: 1,
    });
  };
  await scan(left, 1);
  const partial = await get();
  expect(partial.picks[0]).toMatchObject({ location: left, quantity: 1 });
  await scan(left, 2);
  await scan(upper, 3);
  await scan(left, 1);
  const before = await get();
  expect(before.stops).toEqual([upper, right, "DOCK-1"]);
  expect(before.path[0]?.id).toBe("N-01-01");
  const url = base + "/passages/V-01-00";
  const close = () => api.post("gateway", url, "supervisor", lot, { blocked: true });
  await expect(api.post("gateway", url, "picker", lot, { blocked: true })).rejects.toMatchObject({ status: 403 });
  await expect(
    client("M-01", "WH-KLG-01").post("gateway", url, "supervisor", lot, { blocked: true }),
  ).rejects.toMatchObject({ status: 404 });
  try {
    const closed = await close();
    expect(await close()).toEqual(closed);
    await expect(api.post("gateway", url, "supervisor", lot, { blocked: false })).rejects.toMatchObject({
      status: 409,
    });
    const rerouted = await get();
    expect(rerouted.layoutVersion).toBe(before.layoutVersion + 1);
    expect(rerouted.path[1]?.id).toBe("N-01-02");
    expect(rerouted.distance).toBeGreaterThan(before.distance);
    expect(rerouted.picks).toEqual(before.picks);
    const other = base + "/passages/V-01-01";
    try {
      await api.post("gateway", other, "supervisor", lot + "-isolate", { blocked: true });
      await expect(get()).rejects.toMatchObject({ status: 409, code: "NO_PICKING_ROUTE" });
    } finally {
      await api.post("gateway", other, "supervisor", lot + "-restore", { blocked: false });
    }
  } finally {
    await api.post("gateway", url, "supervisor", lot + "-open", { blocked: false });
  }
  expect((await get()).distance).toBe(before.distance);
  await scan(right, 4);
  const final = await get();
  expect(final).toMatchObject({ stops: [right, "DOCK-1"], picks: [], distance: 8 });
  const shipment = "/v1/shipments/" + shipmentId(orderId);
  await api.post("gateway", shipment + "/pack", "packer", lot, { station: final.station });
  await expect(api.post("gateway", shipment + "/pack", "packer", lot, { station: "DOCK-2" })).rejects.toMatchObject({
    status: 409,
  });
  await api.post("gateway", shipment + "/dispatch", "packer", lot, { carrier: "virtual-carrier" });
  const journal = await api.get<{ kind: string; source: string }[]>("gateway", "/v1/movements?orderId=" + orderId);
  expect(journal.filter((m) => m.kind === "SHIP").map((m) => m.source)).toEqual(["DOCK-1", "DOCK-1", "DOCK-1"]);
  await expect(get()).rejects.toMatchObject({ status: 409, code: "INVALID_RESERVATION_STATE" });
}, 45000);
