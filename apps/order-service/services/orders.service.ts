import type { Identity } from "@configuration/auth";
import { conflict, missing } from "@configuration/errors";
import { listPage } from "@configuration/lists";
import { demoWarehouses } from "@contracts";
import { fingerprint } from "@contracts/fingerprint";
import type { OrderQuery } from "@contracts/order-list";
import { Injectable } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { optionsRequestFor, orderData } from "@order/models/delivery";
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
    private readonly store: OrdersRepository,
    private readonly dependencies: OrderClient,
    jobs: OperationJobs,
  ) {
    this.submitCancellation = defineCancellation(jobs, dependencies);
  }
  list(merchant: string, query: OrderQuery) {
    return this.store.list(merchant, query);
  }
  review(merchant: string) {
    return this.store.review(merchant);
  }
  async create(merchant: string, key: string, payload: OrderInput, headers: Record<string, string>) {
    if (payload.warehouseId && !demoWarehouses.includes(payload.warehouseId)) throw missing("WAREHOUSE_NOT_FOUND");
    const options =
      payload.delivery && !(await this.store.submitted(merchant, key, payload.externalOrderId))
        ? await this.dependencies.deliveryOptions(merchant, key, optionsRequestFor(payload))
        : undefined;
    return this.store.transaction((tx) =>
      tx.once(merchant, "create-order", key, payload, async () => {
        const hash = fingerprint(payload);
        const existing = await tx.external(merchant, payload.externalOrderId);
        if (existing) {
          if (existing.fingerprint !== hash) throw conflict("EXTERNAL_ORDER_CONFLICT");
          return accepted(existing.id, payload.externalOrderId);
        }
        const data = orderData(merchant, payload, options);
        const orderId = await tx.create(merchant, hash, data.request, data.details);
        const { externalOrderId, ...request } = data.request;
        await tx.schedule(orderId, { ...request, orderId }, headers);
        const response = accepted(orderId, externalOrderId);
        await tx.publish(
          orderEvent({ merchant, orderId, version: 0, causationId: key }, { type: "order.created.v1", data: response }),
        );
        return response;
      }),
    );
  }
  async customerHistory(merchant: string, id: string, limit: number, before?: string) {
    const orders = await this.store.history(merchant, id, limit + 1, before);
    if (!orders.length && !before) throw missing("CUSTOMER_NOT_FOUND");
    return listPage("orders", orders, limit, (row) => row.orderId);
  }
  async delivery(merchant: string, id: string) {
    const details = await this.store.recipient(merchant, id);
    if (!details) throw missing("ORDER_DELIVERY_NOT_FOUND");
    return details;
  }
  async forUser(who: Identity, id: string) {
    const order = await this.get(who, id);
    if (!who.roles.includes("merchant") || !order.destination) return order;
    const details = await this.store.recipient(who.merchant, id);
    return details ? { ...order, ...details } : order;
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
