import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import type { ShippingRate, Availability } from "../../../packages/contracts";
@Injectable()
export class NetworkClient {
  warehouses(merchant: string) {
    return internal<ShippingRate[]>("warehouse", "/internal/warehouses", merchant, "planner");
  }
  stock(merchant: string) {
    return internal<Availability[]>("inventory", "/internal/availability", merchant, "planner");
  }
}
