import { CatalogService } from "@catalog/services/catalog.service";
import { CurrentUser, type Identity, InternalActor } from "@configuration/auth";
import type { Actor } from "@contracts/documents";
import { Controller, Get } from "@nestjs/common";

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get("v1/products")
  products(@CurrentUser() who: Identity) {
    return this.catalog.list(who.merchant);
  }

  @Get("internal/products")
  dimensions(@InternalActor() who: Actor) {
    return this.catalog.list(who.merchant);
  }
}
