import { Injectable } from "@nestjs/common";
import { internal } from "../../../packages/configuration/http";
import type { Actor, Inventory } from "../services/types";
import type { Cell } from "../services/route";
@Injectable()
export class PickingClient {
  inventory: Inventory = (who, orderId, action, key) =>
    internal("inventory", `/internal/reservations/${orderId}/actions`, who.merchant, who.actor, {
      key,
      body: action,
    });
  check(who: Actor, id: string) {
    return internal<{ planId?: string; status: string }>(
      "orders",
      `/internal/orders/${id}`,
      who.merchant,
      who.actor,
    );
  }
  layout(who: Actor, id: string) {
    return internal<Cell[]>("warehouse", `/internal/storage/${id}`, who.merchant, who.actor);
  }
}
