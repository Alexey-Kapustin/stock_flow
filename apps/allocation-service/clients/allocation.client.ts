import { internal } from "@configuration/http";
import { availability, shippingRate } from "@contracts";
import { Injectable } from "@nestjs/common";
@Injectable()
export class NetworkClient {
  warehouses(merchant: string) {
    return internal(shippingRate.array(), "warehouse", "/internal/warehouses", merchant, "planner");
  }
  stock(merchant: string) {
    return internal(availability.array(), "inventory", "/internal/availability", merchant, "planner");
  }
}
