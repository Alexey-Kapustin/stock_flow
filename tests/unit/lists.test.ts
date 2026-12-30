import { expect, test } from "bun:test";
import { listPage, pageSize } from "@configuration/lists";
import { invoiceQuery } from "@contracts/document-lists";
import { orderQuery } from "@contracts/order-list";
import { balanceQuery, conflictQuery, movementQuery, taskQuery } from "@contracts/warehouse-lists";

test("the cursor points at the last visible row only when another row exists", () => {
  const key = (value: string) => value;
  expect(listPage("rows", [], 1, key)).toEqual({ rows: [], nextCursor: null });
  expect(listPage("rows", ["a", "b"], 2, key)).toEqual({ rows: ["a", "b"], nextCursor: null });
  expect(listPage("rows", ["a", "b", "c"], 2, key)).toEqual({ rows: ["a", "b"], nextCursor: "b" });
  expect(pageSize(taskQuery.parse({ kind: "RETURN" }))).toBeUndefined();
  expect(pageSize(taskQuery.parse({ cursor: "TSK-1" }))).toBe(50);
  expect(orderQuery.parse({}).limit).toBe(50);
  expect(orderQuery.parse({ limit: "100" }).limit).toBe(100);
});

test("period boundaries compare absolute time and reject invalid database timestamps", () => {
  const createdFrom = "2026-12-30T01:00:00+03:00";
  expect(orderQuery.safeParse({ createdFrom, createdTo: "2026-12-29T22:00:01Z" }).success).toBeTrue();
  expect(orderQuery.safeParse({ createdFrom, createdTo: "2026-12-29T22:00:00Z" }).success).toBeFalse();
  for (const createdTo of ["2026-12-30", "0000-01-01T00:00:00Z", "2026-01-01T00:00:00-17:00"]) {
    expect(movementQuery.safeParse({ createdTo }).success).toBeFalse();
  }
});

test("compound cursors and movement numbers round trip without numeric conversion", () => {
  const field = "a".repeat(120);
  const cursor = [field, field, field, field, "AVAILABLE"].join("~");
  expect(balanceQuery.parse({ cursor }).cursor).toBe(cursor);
  expect(conflictQuery.parse({ cursor: field + "~" + field }).cursor).toBe(field + "~" + field);
  expect(conflictQuery.safeParse({ cursor: "a~b~c" }).success).toBeFalse();
  expect(balanceQuery.safeParse({ cursor: "WH~sku~lot~cell~FAKE" }).success).toBeFalse();
  expect(movementQuery.parse({ cursor: "9223372036854775807" }).cursor).toBe("9223372036854775807");
});

test("only explicit boolean and known state values are accepted", () => {
  expect(invoiceQuery.parse({ closed: "false" }).closed).toBeFalse();
  expect(invoiceQuery.parse({ closed: "true" }).closed).toBeTrue();
  expect(invoiceQuery.safeParse({ closed: "0" }).success).toBeFalse();
  expect(taskQuery.parse({ state: "PICKED,PACKED" }).state).toEqual(["PICKED", "PACKED"]);
  expect(taskQuery.safeParse({ state: "PICKED," }).success).toBeFalse();
  expect(orderQuery.safeParse({ phone: "12345" }).success).toBeFalse();
});
