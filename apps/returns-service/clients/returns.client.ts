import { internal } from "@configuration/http";
import type { Actor } from "@contracts/documents";
import type { ReturnedStock } from "@contracts/network";
import { operationResult, shipmentResult } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
@Injectable()
export class ReturnsClient {
  shipment(who: Actor, id: string) {
    return internal(shipmentResult, "shipping", "/internal/shipments/" + id, who.merchant, who.actor);
  }
  post(who: Actor, key: string, body: ReturnedStock) {
    return internal(operationResult, "receiving", "/internal/returns", who.merchant, who.actor, { key, body });
  }
}
