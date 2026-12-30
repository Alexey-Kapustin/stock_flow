import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { Inject, Injectable } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processBatch } from "@order/services/coordinator";
import { syncCustomers } from "@order/workers/customers";
import { monitor } from "@order/workers/metrics";
import { reconcileOrders } from "@order/workers/reconciliation";
import { BackgroundWorker, task } from "@resilience/worker";

@Injectable()
export class JobsWorker extends BackgroundWorker {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly client: OrderClient,
  ) {
    super();
  }
  protected tasks() {
    return [
      monitor(this.db),
      task("customer sync", 250, () => syncCustomers(this.db, this.client)),
      task("order audit", 1000, () => reconcileOrders(this.db)),
      task("order processing", 50, () => processBatch(this.orders, this.client, 8)),
    ];
  }
}
