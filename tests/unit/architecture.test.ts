import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { missingDemand, scanLine } from "@inventory/models/reservation";

const root = resolve(import.meta.dir, "../..");

for (const pattern of ["apps/*/models/**/*.ts", "algorithms/**/*.ts"]) {
  test(`${pattern} stays independent of Nest and infrastructure`, async () => {
    const paths = Array.from(new Bun.Glob(pattern).scanSync({ cwd: root }));
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const source = await readFile(resolve(root, path), "utf8");
      expect(source, path).not.toMatch(
        /from\s+["'](?:@nestjs|kafkajs|typeorm|fastify|pg["']|@messaging|@observability|@configuration\/(?:http|database)|[^"']*\/(?:controllers|entities|repositories|clients|workers)\/)/,
      );
    }
  });
}

test("HTTP controllers delegate storage and network access to services", async () => {
  const paths = Array.from(new Bun.Glob("apps/*/controllers/**/*.ts").scanSync({ cwd: root }));
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) {
    const source = await readFile(resolve(root, path), "utf8");
    expect(source, path).not.toMatch(
      /from\s+["'](?:typeorm|pg["']|kafkajs|undici|@configuration\/(?:database|documents)|[^"']*\/(?:entities|repositories|clients)\/)/,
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
