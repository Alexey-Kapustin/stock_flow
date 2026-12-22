import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import { periodic } from "@messaging";
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { processNext } from "@order/services/coordinator";
import { monitor } from "@order/workers/metrics";

@Injectable()
export class JobsWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private stops: Array<() => Promise<void>> = [];
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(OrdersRepository) private readonly orders: OrdersRepository,
    @Inject(OrderClient) private readonly client: OrderClient,
  ) {}
  onApplicationBootstrap() {
    this.stops = [
      monitor(this.db),
      periodic("order processing failed", 50, async () => {
        await Promise.all(Array.from({ length: 8 }, () => processNext(this.orders, this.client)));
      }),
    ];
  }
  async onModuleDestroy() {
    await Promise.all(this.stops.map((stop) => stop()));
  }
}
