import { Controller, Get, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { missing } from "../../../packages/configuration/errors";
import { auth, Command, key, parse } from "../../../packages/configuration/http";
import { id } from "../../../packages/contracts";

function scope(req: FastifyRequest, requested?: string) {
  const { warehouse } = auth(req);
  if (warehouse && requested && requested !== warehouse) throw missing("WAREHOUSE_NOT_FOUND");
  return warehouse ?? parse(id.optional(), requested);
}
const count = z.strictObject({ found: z.number().int().min(0).max(1_000_000) });

import { LedgerRepository } from "../repositories/ledger.repository";
import { StockReceivingService } from "../services/receiving.service";
@Controller()
export class InventoryController {
  constructor(
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(StockReceivingService) private readonly receiving: StockReceivingService,
  ) {}
  @Get("v1/inventory")
  inventory(@Req() req: FastifyRequest, @Query("warehouseId") warehouse?: string, @Query("sku") sku?: string) {
    return this.ledger.balances(auth(req).merchant, scope(req, warehouse), parse(id.optional(), sku));
  }

  @Get("v1/movements")
  journal(@Req() req: FastifyRequest, @Query("orderId") order?: string, @Query("warehouseId") warehouse?: string) {
    return this.ledger.movements(auth(req).merchant, parse(id.optional(), order), scope(req, warehouse));
  }

  @Get("v1/inventory/reconcile")
  reconcile(@Req() req: FastifyRequest, @Query("warehouseId") warehouse: string) {
    return this.ledger.reconcile(auth(req).merchant, scope(req, parse(id, warehouse))!);
  }

  @Get("v1/recounts")
  async recounts(@Req() req: FastifyRequest) {
    const { merchant, warehouse } = auth(req, "supervisor");
    return this.ledger.recounts(merchant, warehouse!);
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
