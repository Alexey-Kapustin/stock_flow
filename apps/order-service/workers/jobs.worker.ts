import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { Inject, Injectable } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processBatch } from "@order/services/coordinator";
import { monitor } from "@order/workers/metrics";
import { reconcileOrders } from "@order/workers/reconciliation";
import { BackgroundWorker, task } from "@resilience/worker";

@Injectable()
export class JobsWorker extends BackgroundWorker {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(OrdersRepository) private readonly orders: OrdersRepository,
    @Inject(OrderClient) private readonly client: OrderClient,
  ) {
    super();
  }
  protected tasks() {
    return [
      monitor(this.db),
      task("order audit", 1000, () => reconcileOrders(this.db)),
      task("order processing", 50, () => processBatch(this.orders, this.client, 8)),
    ];
  }
}
