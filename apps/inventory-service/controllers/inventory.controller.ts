import { auth, Command, key, parse } from "@configuration/http";
import { id } from "@contracts";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { Controller, Get, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

const count = z.strictObject({ found: z.number().int().min(0).max(1_000_000) });

@Controller()
export class InventoryController {
  constructor(
    @Inject(InventoryQueryService) private readonly queries: InventoryQueryService,
    @Inject(StockReceivingService) private readonly receiving: StockReceivingService,
  ) {}
  @Get("v1/inventory")
  inventory(@Req() req: FastifyRequest, @Query("warehouseId") warehouse?: string, @Query("sku") sku?: string) {
    return this.queries.balances(auth(req), parse(id.optional(), warehouse), parse(id.optional(), sku));
  }

  @Get("v1/movements")
  journal(@Req() req: FastifyRequest, @Query("orderId") order?: string, @Query("warehouseId") warehouse?: string) {
    return this.queries.movements(auth(req), parse(id.optional(), order), parse(id.optional(), warehouse));
  }

  @Get("v1/inventory/reconcile")
  reconcile(@Req() req: FastifyRequest, @Query("warehouseId") warehouse: string) {
    return this.queries.reconcile(auth(req), parse(id, warehouse));
  }

  @Get("v1/recounts")
  recounts(@Req() req: FastifyRequest) {
    return this.queries.recounts(auth(req, "supervisor"));
  }

  @Post("v1/recounts/:id/complete")
  @Command(count)
  count(@Req() req: FastifyRequest, @Param("id") disputeId: string) {
    const { merchant, actor, warehouse } = auth(req, "supervisor");
    return this.receiving.recount(
      merchant,
      actor,
      parse(id, disputeId),
      key(req),
      parse(count, req.body).found,
      warehouse!,
    );
  }
}
