import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { id } from "../../../packages/contracts";
import { returnRequest, inspection } from "../../../packages/contracts/network";
import { auth, Command, key, parse } from "../../../packages/configuration/http";

import { ReturnsService } from "../services/returns.service";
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
