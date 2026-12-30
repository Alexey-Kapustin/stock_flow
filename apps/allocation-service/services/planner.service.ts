import { allocate } from "@algorithms/allocation";
import { NetworkClient } from "@allocation/clients/allocation.client";
import type { AllocationRequest } from "@contracts";
import type { AllocationResult } from "@contracts/responses";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AllocationService {
  constructor(private readonly network: NetworkClient) {}
  async plan(merchant: string, order: AllocationRequest): Promise<AllocationResult> {
    const [rates, stock] = await Promise.all([this.network.warehouses(merchant), this.network.stock(merchant)]);
    const now = Date.now();
    const proposal = allocate(order, rates, stock, now);
    if (proposal || !order.deliveryPlan) return { proposal };
    const unconstrained = allocate({ items: order.items, allowSplit: order.allowSplit }, rates, stock, now);
    return { proposal, reason: unconstrained ? "DELIVERY_UNAVAILABLE" : "INSUFFICIENT_STOCK" };
  }
}
