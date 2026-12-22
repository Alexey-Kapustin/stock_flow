import { internal } from "@configuration/http";
import type { Actor } from "@contracts/documents";
import type { ReturnedStock, Shipment } from "@contracts/network";
import { Injectable } from "@nestjs/common";
@Injectable()
export class ReturnsClient {
  shipment(who: Actor, id: string) {
    return internal<Shipment>("shipping", "/internal/shipments/" + id, who.merchant, who.actor);
  }
  post(who: Actor, key: string, body: ReturnedStock) {
    return internal("receiving", "/internal/returns", who.merchant, who.actor, { key, body });
  }
}
