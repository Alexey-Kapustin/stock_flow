import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import {
  balanceQuery,
  balanceResponse,
  movementQuery,
  movementResponse,
  recountQuery,
  recountResponse,
} from "@contracts/warehouse-lists";
import { InventoryQueryService } from "@inventory/services/inventory-query.service";
import { StockReceivingService } from "@inventory/services/receiving.service";
import { Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { z } from "zod";

const count = z.strictObject({ found: z.number().int().min(0).max(1_000_000) });

@Controller()
export class InventoryController {
  constructor(
    private readonly queries: InventoryQueryService,
    private readonly receiving: StockReceivingService,
  ) {}
  @Get("v1/inventory")
  @ApiOkResponse({ schema: responseSchema(balanceResponse) })
  inventory(@CurrentUser() who: Identity, @Filters(balanceQuery) query: Input<typeof balanceQuery>) {
    return this.queries.balances(who, query);
  }

  @Get("v1/movements")
  @ApiOkResponse({ schema: responseSchema(movementResponse) })
  journal(@CurrentUser() who: Identity, @Filters(movementQuery) query: Input<typeof movementQuery>) {
    return this.queries.movements(who, query);
  }

  @Get("v1/inventory/reconcile")
  reconcile(@CurrentUser() who: Identity, @Query("warehouseId", IdPipe) warehouse: string) {
    return this.queries.reconcile(who, warehouse);
  }

  @Get("v1/recounts")
  @ApiOkResponse({ schema: responseSchema(recountResponse) })
  recounts(@CurrentUser("supervisor") who: Identity, @Filters(recountQuery) query: Input<typeof recountQuery>) {
    return this.queries.recounts(who, query);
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
