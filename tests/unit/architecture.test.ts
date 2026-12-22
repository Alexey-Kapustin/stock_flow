import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { missingDemand, scanLine } from "../../apps/inventory-service/models/reservation";

test("domain and application do not import infrastructure adapters", async () => {
  const sources = new Bun.Glob("apps/*/{domain,application}/**/*.ts");
  for await (const path of sources.scan({ cwd: resolve(import.meta.dir, "../..") })) {
    const source = await readFile(resolve(import.meta.dir, "../..", path), "utf8");
    expect(source, path).not.toMatch(
      /from\s+["'](?:@nestjs|kafkajs|kysely|fastify|pg["']|[^"']*(?:\/adapters\/|configuration\/(?:http|database)|packages\/(?:messaging|observability)))/,
    );
  }
});

test("disputed units are excluded when calculating outstanding demand", () => {
  const line = {
    lineId: "line-1",
    sku: "KB-01",
    lot: "L-1",
    location: "A-12-04-03",
    quantity: 3,
    picked: 1,
    disputed: 1,
  };
  expect(missingDemand([{ sku: line.sku, quantity: 3 }], [line])).toEqual([{ sku: line.sku, quantity: 1 }]);
  expect(() =>
    scanLine([line], {
      type: "scan",
      scanId: "s1",
      barcode: line.sku,
      lineId: line.lineId,
      location: line.location,
      quantity: 2,
    }),
  ).toThrow("PICK_QUANTITY_EXCEEDED");
});
