import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input, parse } from "@configuration/validation";
import { id } from "@contracts";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ApiQuery } from "@nestjs/swagger";
import { z } from "zod";

const count = z.strictObject({ found: z.number().int().min(0).max(1_000_000) });

@Controller()
export class InventoryController {
  constructor(
    private readonly queries: InventoryQueryService,
    private readonly receiving: StockReceivingService,
  ) {}
  @Get("v1/inventory")
  @ApiQuery({ name: "warehouseId", required: false, type: String })
  @ApiQuery({ name: "sku", required: false, type: String })
  inventory(@CurrentUser() who: Identity, @Query("warehouseId") warehouse?: string, @Query("sku") sku?: string) {
    return this.queries.balances(who, parse(id.optional(), warehouse), parse(id.optional(), sku));
  }

  @Get("v1/movements")
  @ApiQuery({ name: "warehouseId", required: false, type: String })
  @ApiQuery({ name: "orderId", required: false, type: String })
  journal(@CurrentUser() who: Identity, @Query("orderId") order?: string, @Query("warehouseId") warehouse?: string) {
    return this.queries.movements(who, parse(id.optional(), order), parse(id.optional(), warehouse));
  }

  @Get("v1/inventory/reconcile")
  reconcile(@CurrentUser() who: Identity, @Query("warehouseId", IdPipe) warehouse: string) {
    return this.queries.reconcile(who, warehouse);
  }

  @Get("v1/recounts")
  recounts(@CurrentUser("supervisor") who: Identity) {
    return this.queries.recounts(who);
  }

  @Post("v1/recounts/:id/complete")
  @Command(count)
  count(
    @CurrentUser("supervisor") who: Identity,
    @Param("id", IdPipe) disputeId: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof count>,
  ) {
    const { merchant, actor, warehouse } = who;
    return this.receiving.recount(merchant, actor, disputeId, key, body.found, warehouse!);
  }
}
