import type { Navigation } from "@contracts/layout";
import { type Graph, planRoute } from "./index";

export function aisleGraph(layout: Pick<Navigation, "nodes" | "passages">): Graph {
  const graph: Graph = new Map(layout.nodes.map((n) => [n.id, []]));
  for (const { source, target, oneWay, blocked, distance } of layout.passages) {
    if (blocked) continue;
    const from = graph.get(source),
      to = graph.get(target);
    if (!from || !to) throw Error("Unknown passage endpoint");
    from.push({ to: target, distance });
    if (!oneWay) to.push({ to: source, distance });
  }
  return graph;
}

export function warehouseRoute(layout: Navigation, locations: string[], lastLocation?: string) {
  const cells = new Map(layout.locations.map((c) => [c.id, c]));
  const origin = lastLocation ? cells.get(lastLocation)?.accessNode : "START";
  const points = new Map(layout.nodes.map((n) => [n.id, n]));
  if (!origin || !points.has(origin)) return null;
  const grouped = new Map<string, string[]>();
  for (const id of [...new Set(locations)].sort()) {
    const cell = cells.get(id);
    if (!cell?.accessNode || cell.kind !== "STORAGE" || cell.blocked) return null;
    const group = grouped.get(cell.accessNode) ?? [];
    group.push(id);
    grouped.set(cell.accessNode, group);
  }
  const ends = layout.locations
    .filter((c) => c.kind === "SHIPPING" && !c.blocked && c.accessNode === c.id)
    .map((c) => c.id)
    .sort();
  const result = planRoute(aisleGraph(layout), origin, [...grouped.keys()], ends);
  if (!result) return null;
  const station = result.stops.at(-1)!;
  const ordered = result.stops.flatMap((point) => grouped.get(point) ?? []);
  const stops = new Set(result.stopIndices);
  return {
    warehouseId: layout.warehouseId,
    layoutVersion: layout.layoutVersion,
    station,
    unit: "m" as const,
    distance: result.distance,
    strategy: result.strategy,
    comparison: result.comparison,
    stops: [lastLocation ?? "START", ...ordered.filter((id) => id !== lastLocation), station],
    path: result.path.map((id, i) => ({
      ...points.get(id)!,
      pickLocations: stops.has(i) ? (grouped.get(id) ?? []) : [],
    })),
    locations: ordered,
  };
}
