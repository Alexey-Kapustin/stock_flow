import { Module } from "@nestjs/common";
import { DocumentsRepository } from "../../packages/configuration/documents";
import { ShipmentClient } from "../../packages/configuration/shipment";
import { EventHandler, EventsController } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { ShipmentsController } from "./controllers/shipments.controller";
import { ShippingEventsService } from "./services/events.service";
import { ShippingService } from "./services/shipping.service";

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
