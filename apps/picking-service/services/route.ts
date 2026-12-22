import { type Graph, route } from "../../../algorithms/pathfinding";
import { conflict } from "../../../packages/configuration/errors";
import type { ReservationLine } from "../../../packages/contracts";

export type Cell = { location: string; x: number; y: number };
export function pickingRoute(lines: ReservationLine[], cells: Cell[]) {
  // The demo layout has unobstructed rectangular aisles.
  const nodes = [...cells, { location: "START", x: 0, y: 0 }, { location: "DOCK-2", x: 2, y: 0 }];
  const graph: Graph = new Map(
    nodes.map((a) => [
      a.location,
      nodes
        .filter((b) => b !== a)
        .map((b) => ({
          to: b.location,
          distance: Math.abs(a.x - b.x) + Math.abs(a.y - b.y),
        })),
    ]),
  );
  const result = route(
    graph,
    "START",
    lines.filter((l) => l.picked + l.disputed < l.quantity).map((l) => l.location),
    "DOCK-2",
  );
  if (!result) throw conflict("NO_PICKING_ROUTE");
  return result;
}
