import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import type { Actor } from "../../../packages/contracts/documents";
import type { ReturnedStock, Shipment } from "../../../packages/contracts/network";
@Injectable()
export class ReturnsClient {
  shipment(who: Actor, id: string) {
    return internal<Shipment>("shipping", "/internal/shipments/" + id, who.merchant, who.actor);
  }
  post(who: Actor, key: string, body: ReturnedStock) {
    return internal("receiving", "/internal/returns", who.merchant, who.actor, { key, body });
  }
}
