import { conflict, missing } from "@configuration/errors";
import { demoWarehouses } from "@contracts";
import { fingerprint } from "@contracts/fingerprint";
import { Inject, Injectable } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { accepted, type OrderInput, orderEvent } from "@order/models/order";
import { itemProgress } from "@order/models/plan";
import { OrdersRepository } from "@order/repositories/orders.repository";
import { defineCancellation } from "@order/services/cancellation";
import type { Actor } from "@order/services/types";
import { OperationJobs } from "@resilience/jobs";

@Injectable()
export class OrdersService {
  private readonly submitCancellation;

  constructor(
    @Inject(OrdersRepository) private readonly store: OrdersRepository,
    @Inject(OrderClient) dependencies: OrderClient,
    @Inject(OperationJobs) jobs: OperationJobs,
  ) {
    this.submitCancellation = defineCancellation(jobs, dependencies);
  }
  review(merchant: string) {
    return this.store.review(merchant);
  }
  create(merchant: string, key: string, payload: OrderInput, headers: Record<string, string>) {
    if (payload.warehouseId && !demoWarehouses.includes(payload.warehouseId)) throw missing("WAREHOUSE_NOT_FOUND");
    return this.store.transaction((tx) =>
      tx.once(merchant, "create-order", key, payload, async () => {
        const hash = fingerprint(payload);
        const existing = await tx.external(merchant, payload.externalOrderId);
        if (existing) {
          if (existing.fingerprint !== hash) throw conflict("EXTERNAL_ORDER_CONFLICT");
          return accepted(existing.id, payload.externalOrderId);
        }
        const orderId = await tx.create(merchant, hash, payload);
        const { externalOrderId, ...request } = payload;
        await tx.schedule(orderId, { ...request, orderId }, headers);
        const response = accepted(orderId, externalOrderId);
        await tx.publish(
          orderEvent({ merchant, orderId, version: 0, causationId: key }, { type: "order.created.v1", data: response }),
        );
        return response;
      }),
    );
  }
  async get(who: Pick<Actor, "merchant" | "warehouse">, id: string) {
    const row = await this.store.detail(who.merchant, id);
    if (!row || (who.warehouse && who.warehouse !== row.warehouseId)) throw missing("ORDER_NOT_FOUND");
    const { allocation, ...order } = row;
    if (!allocation) return order;
    const { planId, shipments, cost } = allocation;
    return { ...order, planId, cost, shipments, items: itemProgress(order.items, shipments) };
  }
  async cancel(who: Actor, key: string, orderId: string) {
    if (who.warehouse && !(await this.store.atWarehouse(who.merchant, orderId, who.warehouse))) {
      throw missing("ORDER_NOT_FOUND");
    }
    return this.submitCancellation(who, key, orderId);
  }
}
