import { Inject, Injectable } from "@nestjs/common";
import { allocate } from "../../../algorithms/allocation";
import type { AllocationRequest } from "../../../packages/contracts";
import { NetworkClient } from "../clients/allocation.client";

@Injectable()
export class AllocationService {
  constructor(@Inject(NetworkClient) private readonly network: NetworkClient) {}
  async plan(merchant: string, order: AllocationRequest) {
    const [rates, stock] = await Promise.all([this.network.warehouses(merchant), this.network.stock(merchant)]);
    return { proposal: allocate(order, rates, stock, Date.now()) };
  }
}
