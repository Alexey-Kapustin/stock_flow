import { missing } from "@configuration/errors";
import { internal } from "@configuration/http";
import { type FulfillmentAction, reservation, type Station } from "@contracts";
import type { Actor } from "@contracts/documents";
import { product } from "@contracts/responses";
import { Injectable } from "@nestjs/common";

@Injectable()
export class ShipmentClient {
  async reservation(who: Actor, id: string) {
    if (!id.startsWith("SHP-")) throw missing("SHIPMENT_NOT_FOUND");
    const row = await internal(
      reservation,
      "inventory",
      "/internal/reservations/" + id.slice(4),
      who.merchant,
      who.actor,
    );
    if (who.warehouse && who.warehouse !== row.warehouseId) throw missing("SHIPMENT_NOT_FOUND");
    return row;
  }
  private change(who: Actor, id: string, key: string, body: FulfillmentAction) {
    return internal(
      reservation,
      "inventory",
      `/internal/reservations/${id.slice(4)}/actions`,
      who.merchant,
      who.actor,
      { key, body },
    );
  }

  products(who: Actor) {
    return internal(product.array(), "catalog", "/internal/products", who.merchant, who.actor);
  }
  pack(who: Actor, id: string, key: string, station: Station) {
    return this.change(who, id, key, { type: "pack", station });
  }
  dispatch(who: Actor, id: string, key: string) {
    return this.change(who, id, key, { type: "dispatch", carrier: "virtual-carrier" });
  }
}
