export type Edge = { to: string; distance: number };
export type Graph = Map<string, Edge[]>;

function shortestPaths(graph: Graph, start: string) {
  const best = new Map([[start, 0]]);
  const previous = new Map<string, string>();
  const pending = new Set([start]);
  while (pending.size) {
    let node = pending.values().next().value!;
    for (const id of pending) if (best.get(id)! < best.get(node)!) node = id;
    pending.delete(node);
    for (const edge of graph.get(node) ?? []) {
      if (edge.distance < 0) throw Error("Negative distance");
      const next = best.get(node)! + edge.distance;
      if (next >= (best.get(edge.to) ?? Infinity)) continue;
      best.set(edge.to, next);
      previous.set(edge.to, node);
      pending.add(edge.to);
    }
  }
  return { best, previous };
}

export function distances(graph: Graph, start: string) {
  return shortestPaths(graph, start).best;
}

type Cost = (a: string, b: string) => number;
type Plan = { stops: string[]; distance: number };
export type RouteStrategy = "address" | "nearest" | "twoOpt" | "exact";

function length(stops: string[], cost: Cost) {
  let total = 0;
  for (let i = 1; i < stops.length; i++) total += cost(stops[i - 1]!, stops[i]!);
  return total;
}

function nearest(start: string, locations: string[], cost: Cost) {
  const remaining = new Set(locations);
  const order = [start];
  const reach = new Map(locations.map((a) => [a, locations.filter((b) => Number.isFinite(cost(a, b))).length]));
  while (remaining.size) {
    const from = order.at(-1)!;
    let next: string | undefined;
    for (const id of remaining) {
      if (
        !next ||
        reach.get(id)! > reach.get(next)! ||
        (reach.get(id) === reach.get(next) && cost(from, id) < cost(from, next))
      )
        next = id;
    }
    if (!next || !Number.isFinite(cost(from, next))) return null;
    order.push(next);
    remaining.delete(next);
  }
  return order;
}

function twoOpt(plan: Plan, cost: Cost): Plan {
  const stops = plan.stops.slice();
  for (let pass = 0; pass < stops.length; pass++) {
    let gain = 0,
      left = 0,
      right = 0;
    for (let i = 1; i < stops.length - 2; i++) {
      const before = stops[i - 1]!,
        first = stops[i]!;
      let reversal = 0;
      for (let j = i + 1; j < stops.length - 1; j++) {
        const prev = stops[j - 1]!,
          last = stops[j]!,
          after = stops[j + 1]!;
        reversal += cost(last, prev) - cost(prev, last);
        const delta = cost(before, first) + cost(last, after) - cost(before, last) - cost(first, after) - reversal;
        if (delta > gain) {
          gain = delta;
          left = i;
          right = j;
        }
      }
    }
    if (!gain) break;
    stops.splice(left, right - left + 1, ...stops.slice(left, right + 1).reverse());
  }
  return { stops, distance: length(stops, cost) };
}

export const exactLimit = 10;
function exact(start: string, locations: string[], end: string, cost: Cost): Plan {
  const memo = new Map<number, { distance: number; next: number }>();
  function visit(index: number, mask: number): { distance: number; next: number } {
    const key = mask * (locations.length + 1) + index;
    const known = memo.get(key);
    if (known) return known;
    const from = locations[index] ?? start;
    if (!mask) return { distance: cost(from, end), next: -1 };
    let best = { distance: Infinity, next: -1 };
    for (let i = 0; i < locations.length; i++) {
      if (!(mask & (1 << i))) continue;
      const distance = cost(from, locations[i]!) + visit(i, mask ^ (1 << i)).distance;
      if (distance < best.distance) best = { distance, next: i };
    }
    memo.set(key, best);
    return best;
  }
  let mask = (1 << locations.length) - 1;
  let step = visit(locations.length, mask);
  const { distance } = step;
  const stops = [start];
  while (step.next >= 0) {
    stops.push(locations[step.next]!);
    mask ^= 1 << step.next;
    step = visit(step.next, mask);
  }
  return { stops: [...stops, end], distance };
}

export function planRoute(graph: Graph, start: string, locations: string[], ends: string[]) {
  const targets = [...new Set(locations)].filter((id) => id !== start);
  const trees = new Map([start, ...targets].map((id) => [id, shortestPaths(graph, id)]));
  const cost: Cost = (a, b) => trees.get(a)!.best.get(b) ?? Infinity;
  const greedy = nearest(start, targets, cost);
  if (!greedy) return null;
  const comparison: Record<RouteStrategy, number | null> = {
    address: null,
    nearest: null,
    twoOpt: null,
    exact: null,
  };
  let best: (Plan & { strategy: keyof typeof comparison }) | undefined;
  for (const end of ends) {
    const direct = [start, ...targets, end];
    const stops = [...greedy, end];
    const initial = { stops, distance: length(stops, cost) };
    if (!Number.isFinite(initial.distance)) continue;
    const candidates: [keyof typeof comparison, Plan][] = [];
    if (targets.length <= exactLimit) candidates.push(["exact", exact(start, targets, end, cost)]);
    candidates.push(
      ["twoOpt", twoOpt(initial, cost)],
      ["nearest", initial],
      ["address", { stops: direct, distance: length(direct, cost) }],
    );
    for (const [strategy, plan] of candidates) {
      if (!Number.isFinite(plan.distance)) continue;
      comparison[strategy] = Math.min(comparison[strategy] ?? Infinity, plan.distance);
      if (!best || plan.distance < best.distance) best = { ...plan, strategy };
    }
  }
  if (!best) return null;
  const path = [start];
  const stopIndices = [0];
  for (const to of best.stops.slice(1)) {
    const from = path.at(-1)!;
    const { previous } = trees.get(from)!;
    const leg = [];
    for (let at = to; at !== from; at = previous.get(at)!) leg.push(at);
    path.push(...leg.reverse());
    stopIndices.push(path.length - 1);
  }
  return { ...best, path, stopIndices, comparison };
}

export function route(graph: Graph, start: string, locations: string[], end: string): Plan | null {
  const targets = [...new Set(locations)].sort();
  const matrix = new Map([start, ...targets].map((id) => [id, distances(graph, id)]));
  const cost: Cost = (a, b) => matrix.get(a)!.get(b) ?? Infinity;
  const order = nearest(start, targets, cost);
  if (!order) return null;
  const stops = [...order, end],
    distance = length(stops, cost);
  return Number.isFinite(distance) ? { stops, distance } : null;
}
