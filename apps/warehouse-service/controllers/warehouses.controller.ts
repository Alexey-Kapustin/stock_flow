import { CurrentUser, type Identity, InternalActor } from "@configuration/auth";
import { IdPipe } from "@configuration/validation";
import type { Actor } from "@contracts/documents";
import { Controller, Get, Param } from "@nestjs/common";
import { WarehousesService } from "@warehouse/services/warehouses.service";

@Controller()
export class WarehousesController {
  constructor(private readonly service: WarehousesService) {}
  @Get("internal/warehouses")
  rates(@InternalActor() _who: Actor) {
    return this.service.rates();
  }

  @Get("v1/warehouses")
  async warehouses(@CurrentUser() who: Identity) {
    const { warehouse } = who;
    return (await this.service.rates()).filter((rate) => !warehouse || rate.warehouseId === warehouse);
  }

  @Get("v1/warehouses/:id")
  warehouse(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.service.layout(value, who.warehouse);
  }

  @Get("internal/storage/:id")
  storage(@InternalActor() _who: Actor, @Param("id", IdPipe) idValue: string) {
    return this.service.storage(idValue);
  }
}
