import type { AllocationRequest, Availability, Proposal, ShippingRate } from "@contracts";
import { eligibleRoute } from "./delivery";

type Candidate = Proposal & { distance: number; dispatch: number; load: number };
export type Strategy = "cost" | "distance" | "dispatch" | "shipments" | "load";
type Warehouse = ShippingRate & { load?: number };

function compare(a: Candidate, b: Candidate, strategy: Strategy) {
  const score = (plan: Candidate) => (strategy === "shipments" ? plan.parts.length : plan[strategy]);
  return score(a) - score(b) || a.cost - b.cost || a.parts.length - b.parts.length || a.distance - b.distance;
}

export function allocate(
  order: AllocationRequest,
  rates: Warehouse[],
  stock: Availability[],
  now: number,
  strategy: Strategy = "cost",
): Proposal | null {
  const byTime = order.shipBy ? Date.parse(order.shipBy) : Infinity;
  const eligible = rates
    .flatMap((rate) => {
      if (now + rate.dispatchMinutes * 60000 > byTime) return [];
      const route =
        order.deliveryPlan &&
        eligibleRoute(order.deliveryPlan, rate.warehouseId, rate.dispatchMinutes, now, order.shipBy);
      if (order.deliveryPlan && !route) return [];
      return [{ ...rate, route }];
    })
    .sort((a, b) => a.warehouseId.localeCompare(b.warehouseId));
  const available = new Map(stock.map((row) => [`${row.warehouseId}/${row.sku}`, row.quantity]));
  let best: Candidate | undefined;
  function search(start: number, plan: Candidate, demand: AllocationRequest["items"]) {
    if (!demand.length) {
      if (!best || compare(plan, best, strategy) < 0) best = plan;
      return;
    }
    if (order.allowSplit === false && plan.parts.length) return;
    for (let i = start; i < eligible.length; i++) {
      const rate = eligible[i];
      if (!rate) continue;
      const items = demand.map(({ sku, quantity }) => ({
        sku,
        quantity: Math.min(quantity, available.get(`${rate.warehouseId}/${sku}`) ?? 0),
      }));
      const used = items.filter((item) => item.quantity);
      if (!used.length) continue;
      const rest = demand
        .map(({ sku, quantity }, j) => ({ sku, quantity: quantity - (items[j]?.quantity ?? 0) }))
        .filter((item) => item.quantity);
      search(
        i + 1,
        {
          cost: plan.cost + rate.cost,
          distance: plan.distance + (rate.route?.distanceKm ?? rate.distanceKm),
          dispatch: Math.max(plan.dispatch, rate.dispatchMinutes),
          load: Math.max(plan.load, rate.load ?? 0),
          parts: [...plan.parts, { warehouseId: rate.warehouseId, items: used, ...rate.route }],
        },
        rest,
      );
    }
  }
  search(0, { cost: 0, distance: 0, dispatch: 0, load: 0, parts: [] }, order.items);
  return best ? { cost: best.cost, parts: best.parts } : null;
}
