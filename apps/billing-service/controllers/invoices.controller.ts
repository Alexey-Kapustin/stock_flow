import { InvoicesService } from "@billing/services/invoices.service";
import { auth, Command, key, parse } from "@configuration/http";
import { empty, id } from "@contracts";
import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

@Controller("v1/invoices")
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}
  @Get(":id/lines")
  lines(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.invoices.get(auth(req, "merchant").merchant, parse(id, value));
  }
  @Post(":id/close")
  @Command(empty)
  close(@Req() req: FastifyRequest, @Param("id") value: string) {
    parse(empty, req.body ?? {});
    return this.invoices.close(auth(req, "merchant").merchant, parse(id, value), key(req));
  }
}
