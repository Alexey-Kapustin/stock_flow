import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input, parse, responseSchema } from "@configuration/validation";
import { id, warehouseOrigin } from "@contracts";
import { transferTarget } from "@contracts/document-lists";
import type { Actor } from "@contracts/documents";
import { passageResult, passageState, warehouseLayout } from "@contracts/layout";
import { Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse } from "@nestjs/swagger";
import { WarehousesService } from "@warehouse/services/warehouses.service";
import { z } from "zod";

@Controller()
export class WarehousesController {
  constructor(private readonly service: WarehousesService) {}
  @Get("internal/warehouses")
  rates(@InternalActor() _who: Actor) {
    return this.service.rates();
  }

  @Get("v1/warehouses")
  @ApiOkResponse({ schema: responseSchema(warehouseOrigin.array()) })
  async warehouses(@CurrentUser() who: Identity) {
    const { warehouse } = who;
    return (await this.service.rates()).filter((rate) => !warehouse || rate.warehouseId === warehouse);
  }

  @Get("v1/warehouses/:id/transfer-targets")
  @ApiOkResponse({ schema: responseSchema(transferTarget.array()) })
  targets(@CurrentUser("supervisor") who: Identity, @Param("id", IdPipe) id: string) {
    return this.service.targets(who, id);
  }

  @Get("v1/warehouses/:id")
  @ApiOkResponse({ schema: responseSchema(warehouseLayout) })
  warehouse(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.service.layout(value, who.warehouse);
  }

  @Post("v1/warehouses/:id/passages/:passageId")
  @ApiCreatedResponse({ schema: responseSchema(passageResult) })
  @Command(passageState)
  passage(
    @CurrentUser("supervisor") who: Identity,
    @IdempotencyKey() key: string,
    @Param("id", IdPipe) warehouse: string,
    @Param("passageId", IdPipe) passageId: string,
    @CommandBody() body: Input<typeof passageState>,
  ) {
    return this.service.passage(who, key, warehouse, passageId, body.blocked);
  }
  @Get("internal/layout/:id")
  async map(@InternalActor() _who: Actor, @Param("id", IdPipe) warehouse: string) {
    const layout = await this.service.layout(warehouse);
    return {
      ...layout,
      locations: layout.locations.map(({ id, kind, blocked, accessNode }) => ({ id, kind, blocked, accessNode })),
    };
  }
  @Get("internal/storage/:id")
  storage(@InternalActor() _who: Actor, @Param("id", IdPipe) idValue: string, @Query("locations") locations?: string) {
    const cells =
      locations === undefined
        ? undefined
        : parse(
            z
              .string()
              .transform((s) => s.split(","))
              .pipe(id.array().min(1).max(100)),
            locations,
          );
    return this.service.storage(idValue, cells);
  }
}
