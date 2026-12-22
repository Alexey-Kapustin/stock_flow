import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth, Command, internalAuth, key, parse } from "../../../packages/configuration/http";
import { dispatch, id } from "../../../packages/contracts";
import { tracking } from "../../../packages/contracts/network";

import { ShippingService } from "../services/shipping.service";
@Controller()
export class ShipmentsController {
  constructor(@Inject(ShippingService) private readonly shipping: ShippingService) {}
  @Get("internal/shipments/:id")
  internal(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.shipping.get(internalAuth(req), parse(id, value));
  }
  @Get("v1/shipments/:id")
  get(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.shipping.get(auth(req), parse(id, value));
  }
  @Post("v1/shipments/:id/dispatch")
  @Command(dispatch)
  dispatch(@Req() req: FastifyRequest, @Param("id") value: string) {
    parse(dispatch, req.body);
    return this.shipping.dispatch(auth(req, "packer", "supervisor"), parse(id, value), key(req));
  }
  @Post("v1/shipments/:id/tracking")
  @Command(tracking)
  track(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.shipping.track(auth(req, "supervisor"), parse(id, value), key(req), parse(tracking, req.body));
  }
}
