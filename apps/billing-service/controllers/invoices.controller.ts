import { InvoicesService } from "@billing/services/invoices.service";
import { auth, Command, internalAuth, key, parse } from "@configuration/http";
import { empty, id } from "@contracts";
import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

@Controller()
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}
  @Post("internal/invoices/:id/reconcile")
  repair(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.invoices.repair(internalAuth(req).merchant, parse(id, value));
  }
  @Get("v1/invoices/:id/lines")
  lines(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.invoices.get(auth(req, "merchant").merchant, parse(id, value));
  }
  @Post("v1/invoices/:id/close")
  @Command(empty)
  close(@Req() req: FastifyRequest, @Param("id") value: string) {
    parse(empty, req.body ?? {});
    return this.invoices.close(auth(req, "merchant").merchant, parse(id, value), key(req));
  }
}
