import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { RouteStrategy } from "@algorithms/pathfinding";
import { warehouseRoute } from "@algorithms/pathfinding/warehouse";
import { type Navigation, warehouseLayout } from "@contracts/layout";
import type { client } from "@testing/client";
import { randomSequence } from "./index";

export function routeExperiment(layout: Navigation, seed: number, total: number) {
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isSafeInteger(total) || total < 1 || total > 10000)
    throw Error("Provide a nonnegative seed and 1 to 10000 orders");
  const random = randomSequence(seed);
  const bins = layout.locations
    .filter((c) => c.kind === "STORAGE" && c.accessNode && !c.blocked)
    .map((c) => c.id)
    .sort();
  if (bins.length < 6) throw Error("Six available storage locations required");
  const distances: Record<RouteStrategy, number> = { address: 0, nearest: 0, twoOpt: 0, exact: 0 };
  const examples: { order: number; requested: string[]; route: ReturnType<typeof warehouseRoute> }[] = [];
  let compared = 0,
    unreachable = 0,
    matched = 0;
  for (let i = 0; i < total; i++) {
    const order = new Set<string>();
    while (order.size < 6) order.add(bins[Math.floor(random() * bins.length)]!);
    const picks = [...order];
    const plan = warehouseRoute(layout, picks);
    if (examples.length < 20) examples.push({ order: i + 1, requested: picks, route: plan });
    if (!plan) {
      unreachable++;
      continue;
    }
    const { address, nearest, twoOpt, exact } = plan.comparison;
    if (address === null || nearest === null || twoOpt === null || exact === null) continue;
    compared++;
    distances.address += address;
    distances.nearest += nearest;
    distances.twoOpt += twoOpt;
    distances.exact += exact;
    if (twoOpt === exact) matched++;
  }
  const averageMeters = compared
    ? Object.fromEntries(
        Object.entries(distances).map(([name, value]) => [name, Number((value / compared).toFixed(2))]),
      )
    : null;
  return {
    examples,
    summary: {
      warehouseId: layout.warehouseId,
      layoutVersion: layout.layoutVersion,
      seed,
      total,
      compared,
      unreachable,
      matched,
      averageMeters,
    },
  };
}

export async function routeReport(
  api: ReturnType<typeof client>,
  warehouse: string,
  seed: number,
  total: number,
  directory = "runs",
) {
  const layout = warehouseLayout.parse(await api.get("gateway", "/v1/warehouses/" + encodeURIComponent(warehouse)));
  const { examples, summary } = routeExperiment(layout, seed, total);
  await mkdir(directory, { recursive: true });
  const file = join(directory, `picking-route-${layout.warehouseId}-${seed}-${total}.json`);
  await Bun.write(file, JSON.stringify({ summary, layout, examples }, null, 2));
  return { ...summary, report: file };
}
