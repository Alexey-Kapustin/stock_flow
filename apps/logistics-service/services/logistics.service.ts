import type { OptionsRequest, OptionsResult, PickupPoint } from "@contracts/delivery";
import { LogisticsClient } from "@logistics/clients/logistics.client";
import { deliveryOptions, destination, shipmentWeight } from "@logistics/models/delivery";
import { NetworkRepository } from "@logistics/repositories/network.repository";
import { Injectable } from "@nestjs/common";

@Injectable()
export class LogisticsService {
  constructor(
    private readonly network: NetworkRepository,
    private readonly client: LogisticsClient,
  ) {}
  cities() {
    return this.network.cities();
  }
  points(cityId?: string, type?: PickupPoint["type"]) {
    return this.network.points(cityId, type);
  }
  async preview(merchant: string, key: string, request: OptionsRequest) {
    const old = await this.network.previous(merchant, key, request);
    if (old) return old;
    const quote = await this.options(merchant, request);
    return this.network.remember(merchant, key, request, quote);
  }
  async options(merchant: string, request: OptionsRequest): Promise<OptionsResult> {
    const [cities, points] = await Promise.all([
      this.cities(),
      request.type === "COURIER" ? [] : this.network.points(undefined, undefined, request.pickupPointId),
    ]);
    const pickupPoint = points[0];
    const city = destination(request, cities, pickupPoint);
    const [products, warehouses, lanes] = await Promise.all([
      this.client.products(merchant),
      this.client.warehouses(merchant),
      this.network.lanes(city.cityId),
    ]);
    const weight = shipmentWeight(request.items, products, pickupPoint);
    const options = deliveryOptions(request, city, lanes, warehouses, Date.now());
    return { city, pickupPoint, serviceLevel: request.serviceLevel, weight, options };
  }
}
