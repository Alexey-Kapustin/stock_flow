import { Inject, Injectable } from "@nestjs/common";
import type { Tx } from "../../../packages/configuration/database";
import type { Event } from "../../../packages/contracts";
import type { EventHandler } from "../../../packages/messaging/events.controller";
import { LedgerClient } from "../clients/billing.client";
import { charge } from "../models/tariff";
import { accrue } from "../repositories/invoices.repository";
import { operationCharge } from "./accrual";

@Injectable()
export class BillingEventsService implements EventHandler {
  constructor(@Inject(LedgerClient) private readonly ledger: LedgerClient) {}
  async handle(tx: Tx, event: Event) {
    const line = operationCharge(event);
    if (line) await accrue(tx, event.merchantId, event.correlationId, event.eventId, line);
    else if (event.type === "inventory.reservation.shipped.v1") {
      // Replay old shipments written before events included their operation ID.
      for (const op of await this.ledger.operations(event.merchantId, event.correlationId)) {
        const historical = charge(op);
        if (historical) await accrue(tx, event.merchantId, event.correlationId, event.eventId, historical);
      }
    }
  }
}
