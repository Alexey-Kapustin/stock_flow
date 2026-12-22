import { Module } from "@nestjs/common";
import { EventHandler, EventsController } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { OrderClient } from "./clients/order.client";
import { InternalOrdersController, OrdersController } from "./controllers/orders.controller";
import { OrdersRepository } from "./repositories/orders.repository";
import { OrderEventsService } from "./services/events.service";
import { OrdersService } from "./services/orders.service";
import { JobsWorker } from "./workers/jobs.worker";

@Module({
  controllers: [OrdersController, InternalOrdersController, EventsController],
  providers: [
    OrderClient,
    OrdersRepository,
    { provide: EventHandler, useClass: OrderEventsService },
    OrdersService,
    JobsWorker,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
