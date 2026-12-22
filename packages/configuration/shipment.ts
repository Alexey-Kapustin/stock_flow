import { Injectable } from "@nestjs/common";
import type { Product } from "../../algorithms/bin-packing";
import type { FulfillmentAction, Reservation } from "../contracts";
import type { Actor } from "../contracts/documents";
import { missing } from "./errors";
import { internal } from "./http";

@Injectable()
export class ShipmentClient {
  async reservation(who: Actor, id: string) {
    if (!id.startsWith("SHP-")) throw missing("SHIPMENT_NOT_FOUND");
    const row = await internal<Reservation>(
      "inventory",
      "/internal/reservations/" + id.slice(4),
      who.merchant,
      who.actor,
    );
    if (who.warehouse && who.warehouse !== row.warehouseId) throw missing("SHIPMENT_NOT_FOUND");
    return row;
  }
  private change(who: Actor, id: string, key: string, body: FulfillmentAction) {
    return internal<Reservation>(
      "inventory",
      `/internal/reservations/${id.slice(4)}/actions`,
      who.merchant,
      who.actor,
      { key, body },
    );
  }

  products(who: Actor) {
    return internal<Product[]>("catalog", "/internal/products", who.merchant, who.actor);
  }
  pack(who: Actor, id: string, key: string) {
    return this.change(who, id, key, { type: "pack", station: "DOCK-2" });
  }
  dispatch(who: Actor, id: string, key: string) {
    return this.change(who, id, key, { type: "dispatch", carrier: "virtual-carrier" });
  }
}
