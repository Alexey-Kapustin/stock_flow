import { EventSubscriber } from "@messaging/event-subscriber";
import { DirectoryClient, InventoryClient } from "@receiving/clients/receiving.client";
import { ReceiptsController } from "@receiving/controllers/receipts.controller";
import { ReceiptsRepository } from "@receiving/repositories/receipts.repository";
import { ReceivingEventsService } from "@receiving/services/events.service";
import { ReceivingService } from "@receiving/services/receiving.service";
import { OperationJobs } from "@resilience/jobs";

@EventSubscriber(ReceivingEventsService, {
  controllers: [ReceiptsController],
  providers: [InventoryClient, DirectoryClient, OperationJobs, ReceiptsRepository, ReceivingService],
})
export class AppModule {}
