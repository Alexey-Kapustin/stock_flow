import { Injectable } from "@nestjs/common";
import type { Tx } from "../../../packages/configuration/database";
import { documentTransaction } from "../../../packages/configuration/documents";
import type { Event } from "../../../packages/contracts";
import { reservation } from "../../../packages/contracts";
import type { EventHandler } from "../../../packages/messaging/events.controller";
import { recordDispatch } from "./shipping.service";

@Injectable()
export class ShippingEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    if (event.type === "inventory.reservation.shipped.v1") {
      await recordDispatch(documentTransaction(tx), event.merchantId, reservation.parse(event.data));
    }
  }
}
