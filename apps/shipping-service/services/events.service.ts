import type { Tx } from "@configuration/database";
import { documentTransaction } from "@configuration/documents";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/event-handler";
import { Injectable } from "@nestjs/common";
import { recordDispatch } from "@shipping/services/shipping.service";

@Injectable()
export class ShippingEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    if (event.type === "inventory.reservation.shipped.v1") {
      await recordDispatch(documentTransaction(tx), event.merchantId, event.data);
    }
  }
}
