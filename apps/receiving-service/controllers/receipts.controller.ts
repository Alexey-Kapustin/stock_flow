import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth, Command, internalAuth, key, parse } from "../../../packages/configuration/http";
import { id, putaway, receipt } from "../../../packages/contracts";
import { returnedStock } from "../../../packages/contracts/network";

import { ReceivingService } from "../services/receiving.service";
@Controller()
export class ReceiptsController {
  constructor(@Inject(ReceivingService) private readonly receiving: ReceivingService) {}
  @Post("internal/returns")
  returned(@Req() req: FastifyRequest) {
    return this.receiving.returned(internalAuth(req), key(req), parse(returnedStock, req.body));
  }
  @Post("v1/receipts")
  @Command(receipt)
  receive(@Req() req: FastifyRequest) {
    return this.receiving.receive(auth(req, "receiver", "supervisor"), key(req), parse(receipt, req.body));
  }

  @Post("v1/receipts/:id/putaway")
  @Command(putaway)
  putaway(@Req() req: FastifyRequest, @Param("id") receiptId: string) {
    return this.receiving.putaway(
      auth(req, "receiver", "supervisor"),
      key(req),
      parse(id, receiptId),
      parse(putaway, req.body),
    );
  }
}
