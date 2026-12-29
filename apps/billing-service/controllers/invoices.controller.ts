import { InvoicesService } from "@billing/services/invoices.service";
import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, IdPipe } from "@configuration/validation";
import { empty } from "@contracts";
import type { Actor } from "@contracts/documents";
import { Controller, Get, Param, Post } from "@nestjs/common";

@Controller()
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}
  @Post("internal/invoices/:id/reconcile")
  repair(@InternalActor() who: Actor, @Param("id", IdPipe) value: string) {
    return this.invoices.repair(who.merchant, value);
  }
  @Get("v1/invoices/:id/lines")
  lines(@CurrentUser("merchant") who: Identity, @Param("id", IdPipe) value: string) {
    return this.invoices.get(who.merchant, value);
  }
  @Post("v1/invoices/:id/close")
  @Command(empty)
  close(@CurrentUser("merchant") who: Identity, @Param("id", IdPipe) value: string, @IdempotencyKey() key: string) {
    return this.invoices.close(who.merchant, value, key);
  }
}
