import { Module } from "@nestjs/common";
import { EventHandler, EventsController } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { DirectoryClient, InventoryClient } from "./clients/receiving.client";
import { ReceiptsController } from "./controllers/receipts.controller";
import { ReceiptsRepository } from "./repositories/receipts.repository";
import { ReceivingEventsService } from "./services/events.service";
import { ReceivingService } from "./services/receiving.service";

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
