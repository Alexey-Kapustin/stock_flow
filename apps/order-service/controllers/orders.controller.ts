import { Controller, Get, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth, Command, internalAuth, key, parse } from "../../../packages/configuration/http";
import { empty, id, order } from "../../../packages/contracts";
import { traceHeaders } from "../../../packages/observability";

import { OrdersService } from "../services/orders.service";
@Controller("v1/orders")
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}
  @Post()
  @HttpCode(202)
  @Command(order)
  create(@Req() req: FastifyRequest) {
    const { merchant } = auth(req, "merchant");
    return this.orders.create(merchant, key(req), parse(order, req.body), traceHeaders());
  }

  @Get("manual-review")
  queue(@Req() req: FastifyRequest) {
    return this.orders.review(auth(req, "merchant").merchant);
  }

  @Get(":id")
  order(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.orders.get(auth(req), parse(id, value));
  }

  @Get(":id/shipments")
  async shipments(@Req() req: FastifyRequest, @Param("id") value: string) {
    return (await this.orders.get(auth(req), parse(id, value))).shipments;
  }

  @Post(":id/cancel")
  @HttpCode(202)
  @Command(empty)
  cancel(@Req() req: FastifyRequest, @Param("id") value: string) {
    const who = auth(req, "merchant", "supervisor");
    parse(empty, req.body ?? {});
    return this.orders.cancel(who, key(req), parse(id, value));
  }
}

@Controller("internal/orders")
export class InternalOrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}
  @Get(":id")
  order(@Req() req: FastifyRequest, @Param("id") value: string) {
    return this.orders.get(internalAuth(req), parse(id, value));
  }
}
