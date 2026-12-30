import { expect, test } from "bun:test";
import { type Reservation, warehouseOrigin } from "@contracts";
import { customerList, profileDetail } from "@contracts/customers";
import { city, optionsResult, pickupPoint, recipientDetails } from "@contracts/delivery";
import type { JsonObject } from "@contracts/json";
import { orderDetail, orderList, orderShipments } from "@contracts/order-list";
import { taskPage } from "@contracts/warehouse-lists";
import { client, optionalResource, until, untilAvailable } from "@testing/client";

const api = client("M-02");
const other = client();
const prefix = "delivery-" + Date.now();
const sku = "DEMO-B";
const customer = {
  externalId: prefix,
  fullName: "Тестовый Получатель",
  phone: "+79990000001",
  email: "first@example.com",
};
const guest = { fullName: "Гостевой Получатель " + prefix, phone: "+79990000002" };
const address = { city: "Москва", street: "Тверская", building: "7", apartment: "123" };
const courier = { type: "COURIER", address };
const items = [{ sku, quantity: 1 }];
const msk = "WH-MSK-01",
  klg = "WH-KLG-01",
  tul = "WH-TUL-01";
const locker = { type: "LOCKER", pickupPointId: "LKR-MSK-01" };
const after = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();
const post = (key: string, body: JsonObject, seller = api) =>
  seller.post<{ orderId: string; statusUrl: string }>("gateway", "/v1/orders", "merchant", prefix + key, body);
const readDelivery = async (url: string) => recipientDetails.parse(await api.get("gateway", url + "/delivery"));
async function place(warehouseId: string, quantity: number) {
  const staff = client("M-02", warehouseId);
  const lot = prefix + warehouseId;
  const item = { sku, lot, quantity };
  const { receiptId } = await staff.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", lot, {
    supplierDocument: lot,
    warehouseId,
    items: [item],
  });
  await staff.post("gateway", "/v1/receipts/" + receiptId + "/putaway", "receiver", lot, {
    items: [{ ...item, location: "B-02-01-03" }],
  });
}
type Status = {
  status: string;
  reason: string | null;
  estimatedDeliveryAt: string | null;
  shipments: { warehouseId: string; taskId: string; estimatedDeliveryAt: string; distanceKm: number }[];
};
function settled(url: string) {
  return until(async () => {
    const order = await api.get<Status>("gateway", url);
    return ["PENDING", "ALLOCATING"].includes(order.status) ? undefined : order;
  }, "delivery order " + url);
}

test("geography, pickup capacity and SLA validation before accepting a new order", async () => {
  const cities = city.array().parse(await api.get("gateway", "/v1/logistics/cities"));
  expect(cities.map((c) => c.cityId)).toEqual(["KLG", "MSK", "NNV", "SPB", "TUL"]);
  const origins = warehouseOrigin.array().parse(await api.get("gateway", "/v1/warehouses"));
  expect(origins.map((w) => w.cityId)).toEqual(["KLG", "MSK", "TUL"]);
  const points = pickupPoint
    .array()
    .parse(await api.get("gateway", "/v1/logistics/pickup-points?cityId=MSK&type=LOCKER"));
  expect(points).toHaveLength(1);
  expect(points[0]).toMatchObject({ ...locker, maxWeight: 5000 });
  const options = optionsResult.parse(
    await api.post("gateway", "/v1/logistics/options", "merchant", prefix, { ...locker, items }),
  );
  expect(options.options.map((o) => o.warehouseId)).toEqual([msk, klg, tul]);
  expect(options.weight).toBe(100);
  expect(
    await api.post<typeof options>("gateway", "/v1/logistics/options", "merchant", prefix, { ...locker, items }),
  ).toEqual(options);
  await expect(
    api.post("gateway", "/v1/logistics/options", "merchant", prefix, { ...locker, items, serviceLevel: "ECONOMY" }),
  ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
  const base = { items, customer, externalOrderId: prefix + "invalid", delivery: locker };
  for (const [changes, code] of [
    [{ destination: { city: "Москва" } }, "INVALID_REQUEST"],
    [{ customer: { ...customer, phone: "100" } }, "INVALID_REQUEST"],
    [{ delivery: { ...courier, address: { ...address, city: "Неведомый" } } }, "UNSUPPORTED_CITY"],
    [{ delivery: { ...locker, pickupPointId: "bad" } }, "PICKUP_POINT_NOT_FOUND"],
    [{ delivery: { ...locker, city: "Тула" } }, "PICKUP_POINT_CITY_MISMATCH"],
    [{ delivery: { ...locker, type: "PICKUP_POINT" } }, "PICKUP_POINT_TYPE_MISMATCH"],
    [{ items: [{ sku: "KB-01", quantity: 1 }] }, "PICKUP_POINT_DIMENSIONS_EXCEEDED"],
    [{ items: [{ sku, quantity: 51 }] }, "PICKUP_POINT_WEIGHT_EXCEEDED"],
    [{ delivery: { ...locker, deliverBy: after(2) } }, "DELIVERY_UNAVAILABLE"],
    [{ warehouseId: klg, delivery: { ...locker, serviceLevel: "EXPRESS" } }, "DELIVERY_UNAVAILABLE"],
    [{ items: [{ sku: "MISSING", quantity: 1 }] }, "PRODUCT_NOT_FOUND"],
  ] as [JsonObject, string][]) {
    await expect(post("invalid", { ...base, ...changes })).rejects.toMatchObject({ code });
  }
  const created = await post("invalid", { ...base, customer: guest, warehouseId: msk });
  expect(await settled(created.statusUrl)).toMatchObject({
    status: "REJECTED",
    reason: "INSUFFICIENT_STOCK",
    estimatedDeliveryAt: null,
  });
  expect(await readDelivery(created.statusUrl)).toMatchObject({
    customerId: null,
    customer: guest,
    delivery: { ...locker, cityId: "MSK", pickupPoint: points[0] },
  });
  const rejected = orderList.parse(
    await api.get("gateway", "/v1/orders?status=REJECTED&externalOrderId=" + prefix + "invalid"),
  );
  expect(rejected.orders).toHaveLength(1);
  expect(rejected.orders[0]).toMatchObject({
    orderId: created.orderId,
    deliveryType: "LOCKER",
    city: "Москва",
    estimatedDeliveryAt: null,
    shipmentCount: null,
  });
  const list = customerList.parse(await api.get("gateway", "/v1/customers"));
  expect(list.customers.some((c) => c.externalId === prefix || c.fullName === guest.fullName)).toBeFalse();
}, 30000);

test("seller profile, immutable snapshots, concurrent retries, address book and private order history", async () => {
  await place(msk, 3);
  const base = { externalOrderId: prefix + "one", warehouseId: msk, customer, delivery: courier, items };
  const [first, again] = await Promise.all([post("one", base), post("one", base)]);
  expect(again).toEqual(first);
  expect(await post("same", base)).toEqual(first);
  expect((await settled(first.statusUrl)).status).toBe("RESERVED");
  const saved = await readDelivery(first.statusUrl);
  expect(saved.estimatedDeliveryAt).toBeString();
  expect(saved).toMatchObject({ customer, delivery: { ...courier, cityId: "MSK", serviceLevel: "STANDARD" } });
  const id = saved.customerId!;
  expect(id).toStartWith("CUS-");
  const path = "/v1/customers/" + id;
  const changed = { ...base, customer: { ...customer, phone: "+79990000003" } };
  await expect(post("one", changed)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  await expect(post("other", changed)).rejects.toMatchObject({ code: "EXTERNAL_ORDER_CONFLICT" });
  const newer = {
    ...changed,
    externalOrderId: prefix + "two",
    delivery: { ...courier, address: { ...address, building: "15" } },
  };
  const second = await post("two", newer);
  const last = await post("three", {
    ...newer,
    externalOrderId: prefix + "three",
    customer: { ...guest, externalId: prefix },
    delivery: { ...courier, address: { ...address, street: "ТВЕРСКАЯ", building: "15" } },
  });
  for (const created of [second, last]) expect((await settled(created.statusUrl)).status).toBe("RESERVED");
  const current = await until(async () => {
    const snapshot = await optionalResource(() => api.get("gateway", path));
    const data = snapshot === undefined ? undefined : profileDetail.parse(snapshot);
    return data && data.phone === guest.phone && data.addresses.length === 2 ? data : undefined;
  }, "customer projection");
  expect(current).not.toHaveProperty("email");
  expect(current.addresses.map((a) => a.building)).toEqual(["15", "7"]);
  expect(await post("old-retry", base)).toEqual(first);
  expect(await readDelivery(first.statusUrl)).toEqual(saved);
  expect(await api.get("gateway", first.statusUrl)).toMatchObject(saved);
  const history = await api.get<{ orders: { orderId: string }[]; nextCursor: string }>(
    "gateway",
    path + "/orders?limit=2",
  );
  expect(history.orders.map((row) => row.orderId)).toEqual([last.orderId, second.orderId]);
  expect(history.nextCursor).toBe(second.orderId);
  expect(await api.get("gateway", path + "/orders?cursor=" + history.nextCursor)).toMatchObject({
    orders: [{ orderId: first.orderId }],
    nextCursor: null,
  });
  const staff = await api.get("gateway", first.statusUrl, "supervisor");
  for (const field of ["customer", "customerId", "delivery"]) expect(staff).not.toHaveProperty(field);
  for (const resource of [path, path + "/orders", first.statusUrl + "/delivery"]) {
    await expect(api.get("gateway", resource, "supervisor")).rejects.toMatchObject({ status: 403 });
    await expect(other.get("gateway", resource)).rejects.toMatchObject({ status: 404 });
  }
  const otherOrder = await post("one", { ...base, items: [{ sku: "USB-01", quantity: 10000 }] }, other);
  const different = recipientDetails.parse(await other.get("gateway", otherOrder.statusUrl + "/delivery"));
  expect(different.customerId).not.toBe(id);
  const search = "/v1/orders?externalOrderId=" + base.externalOrderId;
  expect(orderList.parse(await other.get("gateway", search)).orders.map((o) => o.orderId)).toEqual([
    otherOrder.orderId,
  ]);
  expect(orderList.parse(await api.get("gateway", search)).orders.map((o) => o.orderId)).toEqual([first.orderId]);
  const filter = "/v1/orders?status=RESERVED&warehouseId=" + msk + "&cityId=MSK&deliveryType=COURIER&customerId=" + id;
  const raw = await api.get("gateway", filter + "&limit=2");
  const page = orderList.parse(raw);
  expect(raw).toEqual(page);
  expect(page.orders.map((o) => o.orderId)).toEqual([last.orderId, second.orderId]);
  expect(page.nextCursor).toBe(second.orderId);
  const next = orderList.parse(await api.get("gateway", filter + "&cursor=" + page.nextCursor));
  expect(next.orders.map((o) => o.orderId)).toEqual([first.orderId]);
  expect(next.orders[0]?.estimatedDeliveryAt).toBe(saved.estimatedDeliveryAt);
  expect(next.nextCursor).toBeNull();
  expect(await other.get<unknown>("gateway", filter)).toEqual({ orders: [], nextCursor: null });
  expect(await other.get<unknown>("gateway", "/v1/orders?cursor=" + page.nextCursor)).toEqual({
    orders: [],
    nextCursor: null,
  });
  expect(await api.get<unknown>("gateway", filter + "&createdTo=2020-01-01T00:00:00Z")).toEqual({
    orders: [],
    nextCursor: null,
  });
  const match = customerList.parse(await api.get("gateway", "/v1/customers?externalId=" + prefix + "&limit=1"));
  expect(match.customers.map((c) => c.customerId)).toEqual([id]);
  expect(await api.get<unknown>("gateway", "/v1/customers?externalId=" + prefix + "extra")).toEqual({
    customers: [],
    nextCursor: null,
  });
  expect(
    await untilAvailable(() => other.get("gateway", "/v1/customers/" + different.customerId), "other profile"),
  ).toMatchObject(customer);
}, 40000);

test("express allocation filters distant stock, a split promise follows the last shipment", async () => {
  await place(klg, 2);
  const pickup = { type: "PICKUP_POINT", pickupPointId: "PVZ-TUL-01", serviceLevel: "EXPRESS" };
  const base = { customer: guest, items, delivery: pickup };
  const failed = await post("no-route", { ...base, externalOrderId: prefix + "no-route" });
  expect(await settled(failed.statusUrl)).toMatchObject({ status: "REJECTED", reason: "DELIVERY_UNAVAILABLE" });
  await place(tul, 2);
  const local = await post("local", { ...base, externalOrderId: prefix + "local" });
  const chosen = await settled(local.statusUrl);
  expect(chosen).toMatchObject({ status: "RESERVED", shipments: [{ warehouseId: tul, distanceKm: 12 }] });
  expect(chosen.estimatedDeliveryAt).toBe(chosen.shipments[0]!.estimatedDeliveryAt);
  const task = await untilAvailable(
    () => client("M-02", tul).get<Reservation>("gateway", "/v1/tasks/" + chosen.shipments[0]!.taskId, "picker"),
    "local pick",
  );
  expect(JSON.stringify(task)).not.toContain(guest.phone);
  expect(await readDelivery(local.statusUrl)).toMatchObject({
    customerId: null,
    delivery: { ...pickup, city: "Тула" },
  });
  const split = await post("split", {
    customer: guest,
    items: [{ sku, quantity: 3 }],
    allowSplit: true,
    delivery: { ...courier, deliverBy: after(1440) },
    externalOrderId: prefix + "split",
  });
  const order = await settled(split.statusUrl);
  expect(order.status).toBe("RESERVED");
  expect(order.shipments.map((s) => s.warehouseId)).toEqual([klg, tul]);
  expect(order.estimatedDeliveryAt).toBe(
    order.shipments
      .map((s) => s.estimatedDeliveryAt)
      .sort()
      .at(-1)!,
  );
  expect((await readDelivery(split.statusUrl)).estimatedDeliveryAt).toBe(order.estimatedDeliveryAt);
  orderDetail.parse(await api.get("gateway", split.statusUrl));
  orderShipments.parse(await api.get("gateway", split.statusUrl + "/shipments"));
  for (const warehouseId of [klg, tul, msk]) {
    const result = orderList.parse(
      await api.get("gateway", "/v1/orders?orderId=" + split.orderId + "&warehouseId=" + warehouseId),
    );
    expect(result.orders).toHaveLength(warehouseId === msk ? 0 : 1);
    if (warehouseId !== msk)
      expect(result.orders[0]).toMatchObject({ shipmentCount: 2, estimatedDeliveryAt: order.estimatedDeliveryAt });
  }
  const url = "/v1/tasks?orderId=" + split.orderId + "&kind=PICK&state=ACTIVE,PICKING&sku=" + sku + "&limit=1";
  const page = await until(async () => {
    const result = taskPage.parse(await api.get("gateway", url));
    return result.nextCursor ? result : undefined;
  }, "both split tasks");
  const more = taskPage.parse(await api.get("gateway", url + "&cursor=" + page.nextCursor));
  expect(more.nextCursor).toBeNull();
  expect([...page.tasks, ...more.tasks].map((t) => t.taskId)).toEqual(order.shipments.map((s) => s.taskId).sort());
  expect(await api.get<unknown>("gateway", "/v1/shipments?orderId=" + split.orderId)).toEqual({
    shipments: [],
    nextCursor: null,
  });
}, 45000);
