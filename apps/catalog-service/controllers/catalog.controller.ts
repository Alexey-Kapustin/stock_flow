import { CatalogService } from "@catalog/services/catalog.service";
import { auth, internalAuth } from "@configuration/http";
import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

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
