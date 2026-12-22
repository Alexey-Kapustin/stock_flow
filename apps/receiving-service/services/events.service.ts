import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import { transferCommand } from "@contracts/network";
import type { EventHandler } from "@messaging/events.controller";
import { Injectable } from "@nestjs/common";
import { received, transferred } from "@receiving/repositories/receipts.repository";

@Injectable()
export class ReceivingEventsService implements EventHandler {
  async handle(tx: Tx, event: Event) {
    if (event.type === "inventory.transfer.v1") {
      const transfer = transferCommand.parse(event.data);
      if (transfer.action === "RECEIVE") await transferred(tx, event.merchantId, event.causationId, transfer);
    }
    if (event.type === "inventory.receipt.posted.v1") await received(tx, event.merchantId, event.aggregateId);
  }
}
