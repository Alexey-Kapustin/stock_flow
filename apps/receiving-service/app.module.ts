import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";
import { DirectoryClient, InventoryClient } from "@receiving/clients/receiving.client";
import { ReceiptsController } from "@receiving/controllers/receipts.controller";
import { ReceiptsRepository } from "@receiving/repositories/receipts.repository";
import { ReceivingEventsService } from "@receiving/services/events.service";
import { ReceivingService } from "@receiving/services/receiving.service";
import { OperationJobs } from "@resilience/jobs";

@Module({
  controllers: [ReceiptsController, EventsController],
  providers: [
    InventoryClient,
    DirectoryClient,
    OperationJobs,
    ReceiptsRepository,
    { provide: EventHandler, useClass: ReceivingEventsService },
    ReceivingService,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
