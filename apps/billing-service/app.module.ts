import { Module } from "@nestjs/common";
import { LedgerClient } from "./clients/billing.client";
import { InvoicesController } from "./controllers/invoices.controller";
import { InvoicesRepository } from "./repositories/invoices.repository";
import { BillingEventsService } from "./services/events.service";
import { InvoicesService } from "./services/invoices.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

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
