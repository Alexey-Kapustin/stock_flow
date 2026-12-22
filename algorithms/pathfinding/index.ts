export type Edge = { to: string; distance: number };
export type Graph = Map<string, Edge[]>;

export function distances(graph: Graph, start: string) {
  const best = new Map([[start, 0]]);
  const pending = new Set([start]);
  while (pending.size) {
    const node = [...pending].reduce((a, b) => (best.get(a)! <= best.get(b)! ? a : b));
    pending.delete(node);
    for (const edge of graph.get(node) ?? []) {
      if (edge.distance < 0) throw Error("Negative distance");
      const next = best.get(node)! + edge.distance;
      if (next >= (best.get(edge.to) ?? Infinity)) continue;
      best.set(edge.to, next);
      pending.add(edge.to);
    }
  }
  return best;
}

export function route(graph: Graph, start: string, locations: string[], end: string) {
  const remaining = new Set(locations);
  const stops = [start];
  let distance = 0;
  while (remaining.size) {
    const from = distances(graph, stops.at(-1)!);
    const next = [...remaining].sort().sort((a, b) => (from.get(a) ?? Infinity) - (from.get(b) ?? Infinity))[0];
    if (next === undefined || !from.has(next)) return null;
    distance += from.get(next)!;
    stops.push(next);
    remaining.delete(next);
  }
  const last = distances(graph, stops.at(-1)!).get(end);
  return last === undefined ? null : { stops: [...stops, end], distance: distance + last };
}
