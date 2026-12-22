import { Module } from "@nestjs/common";
import { InventoryClient, DirectoryClient } from "./clients/receiving.client";
import { ReceiptsController } from "./controllers/receipts.controller";
import { ReceiptsRepository } from "./repositories/receipts.repository";
import { ReceivingEventsService } from "./services/events.service";
import { ReceivingService } from "./services/receiving.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

@Module({
  controllers: [ReceiptsController, EventsController],
  providers: [
    InventoryClient,
    DirectoryClient,
    ReceiptsRepository,
    { provide: EventHandler, useClass: ReceivingEventsService },
    ReceivingService,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
