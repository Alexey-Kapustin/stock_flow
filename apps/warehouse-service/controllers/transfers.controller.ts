import { auth, Command, key, parse } from "@configuration/http";
import { id } from "@contracts";
import { arrival, transfer } from "@contracts/network";
import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import { TransfersService } from "@warehouse/services/transfers.service";
import type { FastifyRequest } from "fastify";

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
