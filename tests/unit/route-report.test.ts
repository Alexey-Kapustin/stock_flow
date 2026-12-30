import { expect, test } from "bun:test";
import type { Navigation } from "@contracts/layout";
import { routeExperiment } from "@simulator/route-report";

test("the simulator replays a seed and reports unreachable orders separately", () => {
  const ids = ["START", "A", "B", "C", "D", "E", "F", "G", "H", "DOCK-2"];
  const layout: Navigation = {
    warehouseId: "MSK",
    layoutVersion: 3,
    nodes: ids.map((id, x) => ({ id, x, y: 0 })),
    passages: ids
      .slice(1)
      .map((target, i) => ({ id: "P" + i, source: ids[i]!, target, distance: 1, blocked: false, oneWay: false })),
    locations: ids
      .slice(1)
      .map((id) => ({ id, accessNode: id, kind: id === "DOCK-2" ? "SHIPPING" : "STORAGE", blocked: id === "G" })),
  };
  const report = routeExperiment(layout, 42, 25);
  expect(report).toEqual(routeExperiment(layout, 42, 25));
  expect(report.summary).toMatchObject({ compared: 25, matched: 25, averageMeters: { exact: 9 }, unreachable: 0 });
  expect(report.examples).toHaveLength(20);
  expect(report.examples.every((o) => !o.requested.includes("G"))).toBe(true);
  layout.passages[0]!.blocked = true;
  const blocked = routeExperiment(layout, 42, 25);
  expect(blocked.summary).toMatchObject({ unreachable: 25, compared: 0, averageMeters: null });
  expect(blocked.examples[0]?.route).toBeNull();
});
