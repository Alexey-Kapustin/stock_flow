import { Injectable, Inject, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { DATABASE } from "../../../packages/configuration/tokens";
import type { Db } from "../../../packages/configuration/database";
import { monitor } from "./metrics";
import { periodic } from "../../../packages/messaging";
import { OrdersRepository } from "../repositories/orders.repository";
import { OrderClient } from "../clients/order.client";
import { processNext } from "../services/coordinator";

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
