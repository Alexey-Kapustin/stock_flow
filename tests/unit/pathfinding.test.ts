import { expect, test } from "bun:test";
import { distances, type Graph, planRoute, route } from "@algorithms/pathfinding";
import { aisleGraph, warehouseRoute } from "@algorithms/pathfinding/warehouse";
import type { Navigation } from "@contracts/layout";
import { checkCapacity } from "@inventory/services/capacity";
import { randomSequence } from "@simulator";

function floor(): Navigation {
  return {
    warehouseId: "MSK",
    layoutVersion: 1,
    nodes: ["START", "X", "Y", "Z", "DOCK-1", "DOCK-2"].map((id, x) => ({ id, x, y: 0 })),
    passages: [
      ["START", "X", 2],
      ["X", "Y", 3],
      ["X", "Z", 5],
      ["Z", "Y", 2],
      ["Y", "DOCK-1", 1],
      ["X", "DOCK-2", 1],
    ].map(([source, target, distance], i) => ({
      source: String(source),
      target: String(target),
      distance: Number(distance),
      oneWay: i === 1,
      id: String(i),
      blocked: false,
    })),
    locations: [
      ["A", "X"],
      ["B", "Y"],
      ["C", "X"],
      ["D", "Z"],
      ["DOCK-1", "DOCK-1"],
      ["DOCK-2", "DOCK-2"],
    ].map(([id, node]) => ({
      id: id!,
      kind: id!.startsWith("DOCK") ? "SHIPPING" : "STORAGE",
      accessNode: node!,
      blocked: false,
    })),
  };
}

test("multiple levels, remaining picks at the current position and the closest packing station", () => {
  const map = floor();
  expect(warehouseRoute(map, ["B", "A", "A", "C"])).toMatchObject({
    stops: ["START", "A", "C", "B", "DOCK-1"],
    distance: 6,
    locations: ["A", "C", "B"],
  });
  expect(warehouseRoute(map, ["A", "C"], "A")).toMatchObject({
    stops: ["A", "C", "DOCK-2"],
    locations: ["A", "C"],
    distance: 1,
  });
  expect(warehouseRoute(map, [], "B")).toMatchObject({ stops: ["B", "DOCK-1"], distance: 1 });
  expect(warehouseRoute(map, ["unknown"])).toBeNull();
  map.locations[0]!.blocked = true;
  expect(warehouseRoute(map, ["A"])).toBeNull();
});

test("paths follow the directed passages and fail explicitly when cut off", () => {
  const map = floor();
  expect(distances(aisleGraph(map), "Y").get("X")).toBe(7);
  map.passages[1]!.blocked = true;
  const detour = warehouseRoute(map, ["B"]);
  expect(detour?.path.map((node) => node.id)).toEqual(["START", "X", "Z", "Y", "DOCK-1"]);
  expect(detour?.distance).toBe(10);
  map.passages[2]!.blocked = true;
  expect(warehouseRoute(map, ["B"])).toBeNull();
  expect(() => distances(new Map([["X", [{ to: "Y", distance: -1 }]]]), "X")).toThrow("Negative distance");
});

test("crossing a later stop does not count as a pick", () => {
  const map = floor();
  const plan = warehouseRoute(map, ["B", "D"]);
  expect(plan?.path.flatMap((node) => node.pickLocations)).toEqual(plan?.locations);
  expect(plan?.path.filter((n) => n.id === "Y").map((n) => n.pickLocations)).toEqual([["B"], []]);
});

test("a closer one-way dead end cannot be visited before its predecessor", () => {
  const graph: Graph = new Map([
    [
      "S",
      [
        { to: "B", distance: 1 },
        { to: "A", distance: 4 },
      ],
    ],
    ["A", [{ to: "B", distance: 2 }]],
    ["B", [{ to: "E", distance: 1 }]],
  ]);
  expect(planRoute(graph, "S", ["B", "A"], ["E"])).toMatchObject({
    stops: ["S", "A", "B", "E"],
    comparison: { address: null, nearest: 7, twoOpt: 7, exact: 7 },
  });
});

test("the exact open route matches enumeration on asymmetric graphs, 2-opt never increases cost", () => {
  const rand = randomSequence(37);
  const picks = ["A", "B", "C", "D", "F"];
  const ids = ["S", ...picks, "E", "G"];
  let improved = 0;
  for (let trial = 0; trial < 30; trial++) {
    const graph: Graph = new Map(
      ids.map((id) => [id, ids.filter((to) => id !== to).map((to) => ({ to, distance: 1 + Math.floor(rand() * 50) }))]),
    );
    const paths = new Map(ids.map((id) => [id, distances(graph, id)]));
    function brute(from: string, remaining: string[]): number {
      const d = paths.get(from)!;
      return remaining.length
        ? Math.min(
            ...remaining.map(
              (to) =>
                d.get(to)! +
                brute(
                  to,
                  remaining.filter((id) => id !== to),
                ),
            ),
          )
        : Math.min(d.get("E")!, d.get("G")!);
    }
    const result = planRoute(graph, "S", picks, ["E", "G"])!;
    expect(result.distance).toBe(brute("S", picks));
    expect(result.comparison.twoOpt!).toBeGreaterThanOrEqual(result.distance);
    expect(result.comparison.twoOpt!).toBeLessThanOrEqual(result.comparison.nearest!);
    if (result.comparison.twoOpt! < result.comparison.nearest!) improved++;
    expect(
      result.path
        .slice(1)
        .reduce((sum, to, i) => sum + graph.get(result.path[i]!)!.find((e) => e.to === to)!.distance, 0),
    ).toBe(result.distance);
  }
  expect(improved).toBeGreaterThan(0);
});

test("large lists skip exponential search and remain deterministic", () => {
  const ids = Array.from({ length: 50 }, (_, i) => String(i).padStart(2, "0"));
  const graph: Graph = new Map(
    ids.map((id, i) => [id, ids.filter((_, j) => Math.abs(i - j) === 1).map((to) => ({ to, distance: 1 }))]),
  );
  const locations = ids.slice(1, -1).reverse();
  const result = planRoute(graph, "00", locations, ["49"])!;
  expect(result.comparison.exact).toBeNull();
  expect(result.stops).toEqual(ids);
  expect(result.distance).toBe(49);
  expect(route(graph, "00", locations, "49")?.distance).toBe(49);
});

test("a single product must fit after rotation even when total volume is available", async () => {
  const line = { sku: "SKU", location: "LOC", quantity: 1 };
  const item = { weight: 1, volume: 450, dimensions: { width: 15, depth: 3, height: 10 } };
  const limit = {
    location: "LOC",
    maxWeight: 10,
    maxVolume: 1000,
    dimensions: { width: 10, depth: 20, height: 5 },
    skus: { SKU: item },
  };
  const tx = { occupied: async () => [] };
  await checkCapacity(tx, "WH", line, [limit]);
  item.dimensions.width = 25;
  await expect(checkCapacity(tx, "WH", line, [limit])).rejects.toMatchObject({ code: "ITEM_DOES_NOT_FIT" });
});
