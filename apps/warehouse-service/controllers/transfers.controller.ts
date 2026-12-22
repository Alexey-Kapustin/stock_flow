import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth, Command, key, parse } from "../../../packages/configuration/http";
import { id } from "../../../packages/contracts";
import { arrival, transfer } from "../../../packages/contracts/network";

import { TransfersService } from "../services/transfers.service";
@Controller("v1/transfers")
export class TransfersController {
  constructor(@Inject(TransfersService) private readonly transfers: TransfersService) {}
  @Post()
  @Command(transfer)
  send(@Req() req: FastifyRequest) {
    return this.transfers.send(auth(req, "supervisor"), key(req), parse(transfer, req.body));
  }
  @Post(":id/receive")
  @Command(arrival)
  receive(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.transfers.receive(
      auth(req, "receiver", "supervisor"),
      key(req),
      parse(id, value),
      parse(arrival, req.body).quantity,
    );
  }
}
