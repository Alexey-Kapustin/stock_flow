import { auth, Command, key, parse } from "@configuration/http";
import { id } from "@contracts";
import { inspection, returnRequest } from "@contracts/network";
import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import { ReturnsService } from "@returns/services/returns.service";
import type { FastifyRequest } from "fastify";

@Controller("v1/returns")
export class ReturnsController {
  constructor(@Inject(ReturnsService) private readonly returns: ReturnsService) {}
  @Post()
  @Command(returnRequest)
  create(@Req() req: FastifyRequest) {
    return this.returns.create(auth(req, "merchant"), key(req), parse(returnRequest, req.body));
  }
  @Post(":id/inspection")
  @Command(inspection)
  inspect(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.returns.inspect(
      auth(req, "receiver", "supervisor"),
      key(req),
      parse(id, value),
      parse(inspection, req.body).decision,
    );
  }
}
