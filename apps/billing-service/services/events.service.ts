import { LedgerClient } from "@billing/clients/billing.client";
import { charge } from "@billing/models/tariff";
import { accrue } from "@billing/repositories/invoices.repository";
import { operationCharge } from "@billing/services/accrual";
import { InvoiceWorkflow } from "@billing/services/invoice.workflow";
import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";
import type { EventHandler } from "@messaging/event-handler";
import { Injectable } from "@nestjs/common";
import { WorkflowClient } from "@nestjs/workflows";

@Injectable()
export class BillingEventsService implements EventHandler {
  constructor(
    private readonly ledger: LedgerClient,
    private readonly workflows: WorkflowClient,
  ) {}
  async handle(tx: Tx, event: Event) {
    if (event.type === "order.status.changed.v1" && event.data.status === "DELIVERED") {
      const { merchantId: merchant, aggregateId: orderId } = event;
      await this.workflows.start(
        InvoiceWorkflow,
        { merchant, orderId },
        { id: "delivery-" + orderId, transaction: tx },
      );
      return;
    }
    const line = operationCharge(event);
    if (line) await accrue(tx, event.merchantId, event.correlationId, event.eventId, line);
    else if (event.type === "inventory.reservation.shipped.v1") {
      for (const op of await this.ledger.operations(event.merchantId, event.correlationId)) {
        const historical = charge(op);
        if (historical) await accrue(tx, event.merchantId, event.correlationId, event.eventId, historical);
      }
    }
  }
}
