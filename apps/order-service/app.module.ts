import { Module } from "@nestjs/common";
import { OrderClient } from "./clients/order.client";
import { OrdersController, InternalOrdersController } from "./controllers/orders.controller";
import { OrdersRepository } from "./repositories/orders.repository";
import { OrderEventsService } from "./services/events.service";
import { OrdersService } from "./services/orders.service";
import { JobsWorker } from "./workers/jobs.worker";
import { OutboxService } from "../../packages/messaging/outbox.service";
import { EventsController, EventHandler } from "../../packages/messaging/events.controller";
import { InboxService } from "../../packages/messaging/inbox.service";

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
