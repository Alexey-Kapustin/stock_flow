import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth, internalAuth } from "../../../packages/configuration/http";

import { CatalogService } from "../services/catalog.service";
@Controller()
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}
  @Get("v1/products")
  products(@Req() req: FastifyRequest) {
    return this.catalog.list(auth(req).merchant);
  }

  @Get("internal/products")
  dimensions(@Req() req: FastifyRequest) {
    return this.catalog.list(internalAuth(req).merchant);
  }
}
