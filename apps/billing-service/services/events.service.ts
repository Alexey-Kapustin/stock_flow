import { LedgerClient } from "@billing/clients/billing.client";
import { charge } from "@billing/models/tariff";
import { accrue } from "@billing/repositories/invoices.repository";
import { operationCharge } from "@billing/services/accrual";
import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/events.controller";
import { Inject, Injectable } from "@nestjs/common";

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
