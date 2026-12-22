import { Controller, Inject, Get, Param, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { id } from "../../../packages/contracts";
import { auth, internalAuth, parse } from "../../../packages/configuration/http";

import { WarehousesService } from "../services/warehouses.service";
@Controller()
export class WarehousesController {
  constructor(@Inject(WarehousesService) private readonly service: WarehousesService) {}
  @Get("internal/warehouses")
  rates(@Req() req: FastifyRequest) {
    internalAuth(req);
    return this.service.rates();
  }

  @Get("v1/warehouses")
  async warehouses(@Req() req: FastifyRequest) {
    const { warehouse } = auth(req);
    return (await this.service.rates()).filter((rate) => !warehouse || rate.warehouseId === warehouse);
  }

  @Get("v1/warehouses/:id")
  warehouse(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.service.layout(parse(id, value), auth(req).warehouse);
  }

  @Get("internal/storage/:id")
  storage(@Req() req: FastifyRequest, @Param("id") idValue: string) {
    internalAuth(req);
    return this.service.storage(parse(id, idValue));
  }
}
