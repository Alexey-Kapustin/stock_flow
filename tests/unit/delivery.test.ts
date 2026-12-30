import { expect, test } from "bun:test";
import { allocate } from "@algorithms/allocation";
import { route } from "@api-gateway/services/router";
import { order, type WarehouseOrigin } from "@contracts";
import { customerId } from "@contracts/customers";
import { type City, optionsRequest, type PickupPoint } from "@contracts/delivery";
import { deliveryOptions, destination, shipmentWeight } from "@logistics/models/delivery";
import { optionsRequestFor, orderData } from "@order/models/delivery";

const items = [{ sku: "SKU", quantity: 2 }];
const customer = { externalId: "abc", fullName: "Имя Фамилия", phone: "+79990000001" };
const base = { externalOrderId: "ext1", items };
const address = { city: "Москва", street: "Тверская", building: "7", apartment: "2", postalCode: "123456" };
const delivery = { type: "COURIER", address };
const city: City = {
  name: "Москва",
  region: "Москва",
  cityId: "MSK",
  latitude: 55.75,
  longitude: 37.62,
  timeZone: "Europe/Moscow",
};
const local: WarehouseOrigin = {
  name: "Москва",
  warehouseId: "W1",
  cityId: "MSK",
  latitude: 55,
  longitude: 37,
  cost: 300,
  dispatchMinutes: 20,
  distanceKm: 999,
};
const warehouses = [local, { ...local, cityId: "KLG", warehouseId: "W2", cost: 10 }];
const lanes = [
  { origin: "MSK", distanceKm: 15, travelMinutes: 40 },
  { origin: "KLG", distanceKm: 180, travelMinutes: 180 },
];
const point: PickupPoint = {
  type: "LOCKER",
  cityId: "MSK",
  pickupPointId: "Point",
  address: "Лесная, 1",
  latitude: 55,
  longitude: 37,
  dimensions: { width: 10, depth: 20, height: 30 },
  maxWeight: 1000,
};
const product = { sku: "SKU", barcode: "SKU", weight: 50, width: 30, depth: 10, height: 10, volume: 3000 };
const now = Date.parse("2026-01-01T10:00:00Z");
const after = (m: number) => new Date(now + m * 60000).toISOString();

test("legacy orders stay valid, new orders pair a buyer with exactly one delivery format", () => {
  expect(order.parse(base)).toEqual(base);
  const old = { ...base, destination: { city: "Воронеж", pickupPointId: "old" } };
  expect(order.parse(old)).toEqual(old);
  const known = { ...base, customer, delivery };
  expect(order.parse(known).delivery?.serviceLevel).toBe("STANDARD");
  for (const payload of [
    { ...base, customer },
    { ...base, delivery },
    { ...old, customer, delivery },
    { ...known, customer: { ...customer, phone: "12345" } },
    { ...known, customer: { ...customer, email: "no domain" } },
    { ...known, delivery: { ...delivery, pickupPointId: "pvz" } },
    { ...known, delivery: { type: "LOCKER", address } },
    { ...known, delivery: { ...delivery, address: { ...address, building: " " } } },
    { ...known, delivery: { ...delivery, address: { ...address, postalCode: "123" } } },
    { ...known, shipBy: after(2), delivery: { ...delivery, deliverBy: after(1) } },
    { ...known, delivery: { ...delivery, deliverBy: "2027-01-01T12:00:00" } },
    { ...known, deliveryPlan: { lanes: [] } },
  ])
    expect(order.safeParse(payload).success).toBeFalse();
});

test("customer ids are merchant-scoped and only private snapshots contain names, phone and street", () => {
  const parsed = order.parse({ ...base, customer, delivery });
  const options = optionsRequestFor(parsed);
  const { request, details } = orderData("M", parsed, {
    city,
    weight: 100,
    serviceLevel: "STANDARD",
    options: deliveryOptions(options, city, lanes, warehouses, now),
  });
  expect(details).toMatchObject({
    customer,
    customerId: customerId("M", "abc"),
    delivery: { type: "COURIER", address },
  });
  expect(details?.customerId).not.toBe(customerId("other", "abc"));
  for (const payload of [options, request]) {
    const raw = JSON.stringify(payload);
    for (const value of [customer.externalId, customer.phone, customer.fullName, address.street, address.postalCode])
      expect(raw).not.toContain(value);
  }
  expect(request.destination).toEqual({ city: city.name });
  expect(route("/v1/customers/x/orders?limit=1")).toBe("orders");
  expect(route("/v1/customers/x")).toBe("customers");
  expect(route("/v1/logistics/options")).toBe("logistics");
});

test("collection validates type, city, rotated dimensions, total volume and mass", () => {
  const pickup = optionsRequest.parse({ type: "LOCKER", items, pickupPointId: "Point" });
  expect(destination(pickup, [city], point)).toEqual(city);
  expect(() => destination(pickup, [city])).toThrow("PICKUP_POINT_NOT_FOUND");
  expect(() => destination(pickup, [city], { ...point, type: "PICKUP_POINT" })).toThrow("PICKUP_POINT_TYPE_MISMATCH");
  expect(() => destination(pickup, [city], { ...point, cityId: "OTHER" })).toThrow("UNSUPPORTED_CITY");
  expect(shipmentWeight(items, [product], point)).toEqual(100);
  expect(() => shipmentWeight(items, [], point)).toThrow("PRODUCT_NOT_FOUND");
  expect(() => shipmentWeight(items, [{ ...product, width: 31 }], point)).toThrow("PICKUP_POINT_DIMENSIONS_EXCEEDED");
  expect(() => shipmentWeight(items, [{ ...product, weight: 501 }], point)).toThrow("PICKUP_POINT_WEIGHT_EXCEEDED");
  expect(() => shipmentWeight([{ sku: "SKU", quantity: 3 }], [product], point)).toThrow("PICKUP_POINT_VOLUME_EXCEEDED");
});

test("dispatch and delivery have independent inclusive deadlines, express is local, ETA is recomputed on replan", () => {
  const request = optionsRequest.parse({
    city: "msk",
    type: "COURIER",
    items,
    shipBy: after(20),
    deliverBy: after(300),
  });
  expect(destination(request, [city])).toBe(city);
  const options = deliveryOptions(request, city, lanes, warehouses, now);
  expect(options).toEqual([
    { warehouseId: "W1", transitMinutes: 280, distanceKm: 15, dispatchMinutes: 20, estimatedDeliveryAt: after(300) },
  ]);
  for (const args of [
    { shipBy: after(19) },
    { deliverBy: after(299) },
    { warehouseId: "W2", serviceLevel: "EXPRESS" as const },
  ]) {
    expect(() => deliveryOptions({ ...request, ...args }, city, lanes, warehouses, now)).toThrow(
      "DELIVERY_UNAVAILABLE",
    );
  }
  const express = deliveryOptions({ ...request, serviceLevel: "EXPRESS" }, city, lanes, warehouses, now);
  expect(express.map((o) => o.warehouseId)).toEqual(["W1"]);
  expect(express[0]?.estimatedDeliveryAt).toBe(after(120));
  const stock = warehouses.map((w) => ({ warehouseId: w.warehouseId, sku: "SKU", quantity: 2 }));
  const demand = { items, deliveryPlan: { lanes: options, deliverBy: after(300) } };
  expect(allocate(demand, warehouses, stock, now)?.parts).toEqual([
    { warehouseId: "W1", items, estimatedDeliveryAt: after(300), distanceKm: 15 },
  ]);
  expect(allocate(demand, warehouses, stock, now + 1)).toBeNull();
  expect(allocate({ items }, warehouses, stock, now)?.cost).toBe(10);
});
