import { internal } from "@configuration/http";
import type { Availability, ShippingRate } from "@contracts";
import { Injectable } from "@nestjs/common";
@Injectable()
export class NetworkClient {
  warehouses(merchant: string) {
    return internal<ShippingRate[]>("warehouse", "/internal/warehouses", merchant, "planner");
  }
  stock(merchant: string) {
    return internal<Availability[]>("inventory", "/internal/availability", merchant, "planner");
  }
}
