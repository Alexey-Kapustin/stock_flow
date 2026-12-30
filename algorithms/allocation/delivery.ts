import type { DeliveryPlan } from "@contracts/delivery";

export function estimate(
  now: number,
  dispatchMinutes: number,
  transitMinutes: number,
  shipBy?: string,
  deliverBy?: string,
) {
  const dispatch = now + dispatchMinutes * 60000;
  const arrival = dispatch + transitMinutes * 60000;
  if ((shipBy && dispatch > Date.parse(shipBy)) || (deliverBy && arrival > Date.parse(deliverBy))) return;
  return new Date(arrival).toISOString();
}

export function eligibleRoute(
  plan: DeliveryPlan,
  warehouseId: string,
  dispatchMinutes: number,
  now: number,
  shipBy?: string,
) {
  const lane = plan.lanes.find((candidate) => candidate.warehouseId === warehouseId);
  if (!lane) return;
  const estimatedDeliveryAt = estimate(now, dispatchMinutes, lane.transitMinutes, shipBy, plan.deliverBy);
  if (estimatedDeliveryAt) return { distanceKm: lane.distanceKm, estimatedDeliveryAt };
}
