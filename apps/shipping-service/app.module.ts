import { DocumentsRepository } from "@configuration/documents";
import { ShipmentClient } from "@configuration/shipment";
import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";
import { ShipmentsController } from "@shipping/controllers/shipments.controller";
import { ShippingEventsService } from "@shipping/services/events.service";
import { ShippingService } from "@shipping/services/shipping.service";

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
