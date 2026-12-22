import { Module } from "@nestjs/common";
import { ShipmentsController } from "./controllers/shipments.controller";
import { ShippingEventsService } from "./services/events.service";
import { ShippingService } from "./services/shipping.service";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { ShipmentClient } from "../../packages/configuration/shipment";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

@Module({
  controllers: [ShipmentsController, EventsController],
  providers: [
    { provide: EventHandler, useClass: ShippingEventsService },
    ShippingService,
    DocumentsRepository,
    ShipmentClient,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
