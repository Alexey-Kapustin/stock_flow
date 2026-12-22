import { conflict, missing } from "@configuration/errors";
import { demoWarehouses, type OrderStatus, orderStatus } from "@contracts";
import { fingerprint } from "@contracts/fingerprint";
import { Inject, Injectable } from "@nestjs/common";
import { OrderClient } from "@order/clients/order.client";
import { accepted, type OrderInput } from "@order/models/order";
import { aggregate, itemProgress, shipment } from "@order/models/plan";
import { OrdersRepository } from "@order/repositories/orders.repository";
import type { Actor } from "@order/services/types";

@Injectable()
export class OrdersService {
  constructor(
    @Inject(OrdersRepository) private readonly store: OrdersRepository,
    @Inject(OrderClient) private readonly dependencies: OrderClient,
  ) {}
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
        const reservePayload = {
          orderId,
          warehouseId: payload.warehouseId,
          items: payload.items,
          shipBy: payload.shipBy,
          allowSplit: payload.allowSplit,
          destination: payload.destination,
        };
        await tx.schedule(orderId, reservePayload, headers);
        const response = accepted(orderId, payload.externalOrderId);
        await tx.publish({
          type: "order.created.v1",
          merchantId: merchant,
          aggregateId: orderId,
          aggregateVersion: 1,
          correlationId: orderId,
          causationId: key,
          data: response,
        });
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
  cancel(who: Actor, key: string, orderId: string) {
    return this.store.transaction(async (tx) => {
      const row = await tx.lock(who.merchant, orderId);
      if (!row || (who.warehouse && who.warehouse !== row.warehouse)) throw missing("ORDER_NOT_FOUND");
      return tx.once<{ orderId: string; status: OrderStatus }>(who.merchant, "cancel", key, { orderId }, async () => {
        if (["PENDING", "ALLOCATING"].includes(row.status)) throw conflict("RESERVATION_PENDING");
        if (["REJECTED", "MANUAL_REVIEW"].includes(row.status)) throw conflict("ORDER_REJECTED");
        if (!row.warehouse && row.allocation) {
          const { planId, shipments } = row.allocation;
          const result = await this.dependencies.settle(who, {
            orderId,
            planId,
            action: "cancel",
            parts: shipments.map((p) => p.partId),
          });
          const updated = shipments.map((part) =>
            shipment(part, result.reservations.find((r) => r.orderId === part.partId)!),
          );
          const status = aggregate(updated.map((r) => r.status));
          const version = await tx.save(orderId, status, { ...row.allocation, shipments: updated });
          await tx.publish({
            type: "order.status.changed.v1",
            merchantId: who.merchant,
            aggregateId: orderId,
            aggregateVersion: version + 1,
            correlationId: orderId,
            causationId: key,
            data: { orderId, status },
          });
          return { orderId, status };
        }
        const result = await this.dependencies.cancel(who, orderId, key);
        return { orderId, status: orderStatus(result.state) };
      });
    });
  }
}
