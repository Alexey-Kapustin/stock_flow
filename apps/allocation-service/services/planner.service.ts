import { allocate } from "@algorithms/allocation";
import { NetworkClient } from "@allocation/clients/allocation.client";
import type { AllocationRequest } from "@contracts";
import type { AllocationResult } from "@contracts/responses";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class AllocationService {
  constructor(@Inject(NetworkClient) private readonly network: NetworkClient) {}
  async plan(merchant: string, order: AllocationRequest): Promise<AllocationResult> {
    const [rates, stock] = await Promise.all([this.network.warehouses(merchant), this.network.stock(merchant)]);
    return { proposal: allocate(order, rates, stock, Date.now()) };
  }
}
