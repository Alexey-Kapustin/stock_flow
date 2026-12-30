import { EventSubscriber } from "@messaging/event-subscriber";
import { OrderClient } from "@order/clients/order.client";
import {
  CustomerOrdersController,
  InternalOrdersController,
  OrdersController,
} from "@order/controllers/orders.controller";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { OrderEventsService } from "@order/services/events.service";
import { OrdersService } from "@order/services/orders.service";
import { JobsWorker } from "@order/workers/jobs.worker";
import { OperationJobs } from "@resilience/jobs";

@EventSubscriber(OrderEventsService, {
  controllers: [OrdersController, InternalOrdersController, CustomerOrdersController],
  providers: [OrderClient, OrdersRepository, OperationJobs, OrdersService, JobsWorker],
})
export class AppModule {}
