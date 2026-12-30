import { internal } from "@configuration/http";
import { warehouseOrigin } from "@contracts";
import { product } from "@contracts/responses";
import { Injectable } from "@nestjs/common";

@Injectable()
export class LogisticsClient {
  warehouses(merchant: string) {
    return internal(warehouseOrigin.array(), "warehouse", "/internal/warehouses", merchant, "logistics");
  }
  products(merchant: string) {
    return internal(product.array(), "catalog", "/internal/products", merchant, "logistics");
  }
}
