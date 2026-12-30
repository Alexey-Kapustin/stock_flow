import { estimate } from "@algorithms/allocation/delivery";
import { conflict, invalid, missing } from "@configuration/errors";
import type { WarehouseOrigin } from "@contracts";
import type { City, OptionsRequest, OptionsResult, PickupPoint } from "@contracts/delivery";
import type { Product } from "@contracts/responses";

export type Lane = { origin: string; distanceKm: number; travelMinutes: number };

export function destination(request: OptionsRequest, cities: City[], point?: PickupPoint) {
  if (request.type !== "COURIER") {
    if (!point || point.pickupPointId !== request.pickupPointId) throw missing("PICKUP_POINT_NOT_FOUND");
    if (point.type !== request.type) throw conflict("PICKUP_POINT_TYPE_MISMATCH");
  }
  const key = request.city?.replace(/\s+/g, " ").toLowerCase();
  const city = cities.find((c) =>
    key ? c.name.toLowerCase() === key || c.cityId.toLowerCase() === key : c.cityId === point?.cityId,
  );
  if (!city) throw invalid("UNSUPPORTED_CITY");
  if (point && city.cityId !== point.cityId) throw conflict("PICKUP_POINT_CITY_MISMATCH");
  return city;
}

function sides({ width, depth, height }: PickupPoint["dimensions"]) {
  return [width, depth, height].sort((a, b) => a - b);
}

export function shipmentWeight(items: OptionsRequest["items"], products: Product[], point?: PickupPoint) {
  const catalog = new Map(products.map((p) => [p.sku, p]));
  let weight = 0,
    volume = 0;
  const limits = point && sides(point.dimensions);
  for (const { sku, quantity } of items) {
    const product = catalog.get(sku);
    if (!product) throw missing("PRODUCT_NOT_FOUND");
    if (limits && sides(product).some((size, i) => size > limits[i]!))
      throw conflict("PICKUP_POINT_DIMENSIONS_EXCEEDED");
    weight += product.weight * quantity;
    volume += product.volume * quantity;
  }
  if (point) {
    if (weight > point.maxWeight) throw conflict("PICKUP_POINT_WEIGHT_EXCEEDED");
    const { width, depth, height } = point.dimensions;
    if (volume > width * depth * height) throw conflict("PICKUP_POINT_VOLUME_EXCEEDED");
  }
  return weight;
}

export function deliveryOptions(
  request: OptionsRequest,
  city: City,
  lanes: Lane[],
  warehouses: WarehouseOrigin[],
  now: number,
) {
  const { serviceLevel, warehouseId, shipBy, deliverBy } = request;
  if (warehouseId && !warehouses.some((w) => w.warehouseId === warehouseId)) throw missing("WAREHOUSE_NOT_FOUND");
  if (shipBy && deliverBy && Date.parse(shipBy) > Date.parse(deliverBy)) throw invalid("INVALID_DELIVERY_DEADLINE");
  const handling = { EXPRESS: 0, STANDARD: 180, ECONOMY: 1440 }[serviceLevel];
  const lastMile = request.type === "COURIER" ? 60 : 30;
  const options: OptionsResult["options"] = [];
  for (const warehouse of warehouses) {
    if (warehouseId && warehouse.warehouseId !== warehouseId) continue;
    if (serviceLevel === "EXPRESS" && warehouse.cityId !== city.cityId) continue;
    const lane = lanes.find((l) => l.origin === warehouse.cityId);
    if (!lane) continue;
    const transitMinutes = lane.travelMinutes + handling + lastMile;
    const { dispatchMinutes } = warehouse;
    const estimatedDeliveryAt = estimate(now, dispatchMinutes, transitMinutes, shipBy, deliverBy);
    if (estimatedDeliveryAt)
      options.push({
        warehouseId: warehouse.warehouseId,
        distanceKm: lane.distanceKm,
        transitMinutes,
        dispatchMinutes,
        estimatedDeliveryAt,
      });
  }
  if (!options.length) throw conflict("DELIVERY_UNAVAILABLE");
  return options.sort(
    (a, b) => a.estimatedDeliveryAt.localeCompare(b.estimatedDeliveryAt) || a.warehouseId.localeCompare(b.warehouseId),
  );
}
