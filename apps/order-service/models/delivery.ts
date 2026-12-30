import { Failure } from "@configuration/errors";
import type { AllocationRequest, OrderStatus } from "@contracts";
import { customerId } from "@contracts/customers";
import type { DeliverySnapshot, OptionsRequest, OptionsResult, RecipientDetails } from "@contracts/delivery";
import type { OrderInput } from "@order/models/order";
import type { Shipment } from "@order/models/plan";

export type StoredOrder = AllocationRequest & { externalOrderId: string; warehouseId?: string };

export function optionsRequestFor({ delivery, items, warehouseId, shipBy }: OrderInput): OptionsRequest {
  if (!delivery) throw Error("Delivery required");
  const demand = { items, warehouseId, shipBy };
  if (delivery.type !== "COURIER") return { ...demand, ...delivery };
  const { type, address, serviceLevel, deliverBy } = delivery;
  return { ...demand, type, city: address.city, serviceLevel, deliverBy };
}

export function orderData(
  merchant: string,
  payload: OrderInput,
  result?: OptionsResult,
): {
  request: StoredOrder;
  details?: RecipientDetails;
} {
  const { customer, delivery, ...request } = payload;
  if (!delivery && !customer) return { request };
  if (!result || !delivery || !customer || result.serviceLevel !== delivery.serviceLevel)
    throw new Failure(502, "INVALID_DEPENDENCY_RESPONSE");
  const { city, weight, options, pickupPoint } = result;
  const base = {
    cityId: city.cityId,
    city: city.name,
    serviceLevel: delivery.serviceLevel,
    deliverBy: delivery.deliverBy,
    weight,
  };
  let snapshot: DeliverySnapshot;
  if (delivery.type === "COURIER") {
    snapshot = { ...base, type: delivery.type, address: { ...delivery.address, city: city.name } };
  } else {
    if (
      !pickupPoint ||
      pickupPoint.cityId !== city.cityId ||
      pickupPoint.pickupPointId !== delivery.pickupPointId ||
      pickupPoint.type !== delivery.type
    )
      throw new Failure(502, "INVALID_DEPENDENCY_RESPONSE");
    snapshot = { ...base, type: delivery.type, pickupPointId: pickupPoint.pickupPointId, pickupPoint };
  }
  const direct = options.find((option) => option.warehouseId === request.warehouseId);
  if (request.warehouseId && !direct) throw new Failure(502, "INVALID_DEPENDENCY_RESPONSE");
  return {
    request: {
      ...request,
      destination: { city: city.name, ...(pickupPoint && { pickupPointId: pickupPoint.pickupPointId }) },
      deliveryPlan: {
        deliverBy: delivery.deliverBy,
        lanes: options.map(({ warehouseId, distanceKm, transitMinutes }) => ({
          warehouseId,
          distanceKm,
          transitMinutes,
        })),
      },
    },
    details: {
      customerId: customer.externalId ? customerId(merchant, customer.externalId) : null,
      customer,
      delivery: snapshot,
      estimatedDeliveryAt: direct?.estimatedDeliveryAt ?? null,
    },
  };
}

export function deliveryEstimate(
  status: OrderStatus,
  direct: Date | null,
  shipments: Pick<Shipment, "estimatedDeliveryAt">[] | null,
) {
  if (["REJECTED", "CANCELLED", "CANCELLING", "EXPIRED", "MANUAL_REVIEW"].includes(status)) return null;
  return direct?.toISOString() ?? latestArrival(shipments ?? []);
}

export function latestArrival(shipments: Pick<Shipment, "estimatedDeliveryAt">[]) {
  const arrivals = shipments.map((part) => part.estimatedDeliveryAt).filter((value): value is string => !!value);
  return arrivals.sort().at(-1) ?? null;
}
