import { internal } from "@configuration/http";
import { reservation } from "@contracts";
import { navigation } from "@contracts/layout";
import { orderSummary } from "@contracts/responses";
import { Injectable } from "@nestjs/common";
import type { Actor, Inventory } from "@picking/services/types";
@Injectable()
export class PickingClient {
  inventory: Inventory = (who, orderId, action, key) =>
    internal(reservation, "inventory", `/internal/reservations/${orderId}/actions`, who.merchant, who.actor, {
      key,
      body: action,
    });
  lookup(who: Actor, id: string) {
    return internal(reservation, "inventory", "/internal/reservations/" + id, who.merchant, who.actor);
  }
  check(who: Actor, id: string) {
    return internal(orderSummary, "orders", `/internal/orders/${id}`, who.merchant, who.actor);
  }
  layout(who: Actor, id: string) {
    return internal(navigation, "warehouse", `/internal/layout/${id}`, who.merchant, who.actor);
  }
}
