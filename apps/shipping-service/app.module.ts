import { DocumentsRepository } from "@configuration/documents";
import { ShipmentClient } from "@configuration/shipment";
import { EventSubscriber } from "@messaging/event-subscriber";
import { ShipmentsController } from "@shipping/controllers/shipments.controller";
import { ShippingEventsService } from "@shipping/services/events.service";
import { ShippingService } from "@shipping/services/shipping.service";

@EventSubscriber(ShippingEventsService, {
  controllers: [ShipmentsController],
  providers: [ShippingService, DocumentsRepository, ShipmentClient],
})
export class AppModule {}
