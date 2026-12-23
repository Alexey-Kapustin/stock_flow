import { EventHandler } from "@messaging/event-handler";
import { EventsController } from "@messaging/events.controller";
import { InboxService } from "@messaging/inbox.service";
import { OutboxService } from "@messaging/outbox.service";
import { Module } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { InternalOrdersController, OrdersController } from "@order/controllers/orders.controller";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { OrderEventsService } from "@order/services/events.service";
import { OrdersService } from "@order/services/orders.service";
import { JobsWorker } from "@order/workers/jobs.worker";
import { OperationJobs } from "@resilience/jobs";

@Module({
  controllers: [OrdersController, InternalOrdersController, EventsController],
  providers: [
    OrderClient,
    OrdersRepository,
    OperationJobs,
    { provide: EventHandler, useClass: OrderEventsService },
    OrdersService,
    JobsWorker,
    OutboxService,
    InboxService,
  ],
})
export class AppModule {}
