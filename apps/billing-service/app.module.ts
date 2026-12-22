import { LedgerClient } from "@billing/clients/billing.client";
import { InvoicesController } from "@billing/controllers/invoices.controller";
import { InvoicesRepository } from "@billing/repositories/invoices.repository";
import { BillingEventsService } from "@billing/services/events.service";
import { InvoicesService } from "@billing/services/invoices.service";
import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";

@Module({
  controllers: [InvoicesController, EventsController],
  providers: [
    LedgerClient,
    InvoicesRepository,
    { provide: EventHandler, useClass: BillingEventsService },
    InvoicesService,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
