import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { empty, order } from "@contracts";
import type { Actor } from "@contracts/documents";
import { Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { traceHeaders } from "@observability";
import { OrdersService } from "@order/services/orders.service";

@Controller("v1/orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Post()
  @HttpCode(202)
  @Command(order)
  create(
    @CurrentUser("merchant") who: Identity,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof order>,
  ) {
    return this.orders.create(who.merchant, key, body, traceHeaders());
  }

  @Get("manual-review")
  queue(@CurrentUser("merchant") who: Identity) {
    return this.orders.review(who.merchant);
  }

  @Get(":id")
  order(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.orders.get(who, value);
  }

  @Get(":id/shipments")
  async shipments(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return (await this.orders.get(who, value)).shipments;
  }

  @Post(":id/cancel")
  @HttpCode(202)
  @Command(empty)
  cancel(
    @CurrentUser("merchant", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
  ) {
    return this.orders.cancel(who, key, value);
  }
}

@Controller("internal/orders")
export class InternalOrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get(":id")
  order(@InternalActor() who: Actor, @Param("id", IdPipe) value: string) {
    return this.orders.get(who, value);
  }
}
