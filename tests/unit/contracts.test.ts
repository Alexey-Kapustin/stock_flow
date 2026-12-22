import { expect, test } from "bun:test";
import { fingerprint } from "../../packages/configuration/database";
import { order, receipt, scan, warehouseId } from "../../packages/contracts";
import { randomSequence } from "../../tools/warehouse-simulator";

test("the order contract rejects duplicate SKUs and fractional quantities", () => {
  const item = { sku: "KB-01", quantity: 1 };
  expect(order.safeParse({ externalOrderId: "test", warehouseId, items: [item, item] }).success).toBe(false);
  expect(order.safeParse({ externalOrderId: "test", warehouseId, items: [{ ...item, quantity: 1.5 }] }).success).toBe(
    false,
  );
});
test("the receipt rejects damaged quantities above actual quantities", () => {
  expect(
    receipt.safeParse({
      warehouseId,
      supplierDocument: "doc",
      items: [
        {
          sku: "KB-01",
          lot: "b-1",
          quantity: 1,
          damaged: 2,
        },
      ],
    }).success,
  ).toBe(false);
});
test("canonical fingerprints ignore object order and preserve array order", () => {
  expect(fingerprint({ x: [1, 2], y: 1 })).toBe(fingerprint({ y: 1, x: [1, 2] }));
  expect(fingerprint({ x: [1, 2] })).not.toBe(fingerprint({ x: [2, 1] }));
});
test("scanner contract rejects an address without a barcode", () => {
  expect(scan.safeParse({ scanId: "s1", lineId: "l1", location: "A-12-04-03", quantity: 1 }).success).toBe(false);
});
test("load generation replays the seed", () => {
  const a = randomSequence(1042);
  const b = randomSequence(1042);
  expect(Array.from({ length: 10 }, a)).toEqual(Array.from({ length: 10 }, b));
});
