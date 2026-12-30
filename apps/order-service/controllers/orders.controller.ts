import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { empty, order } from "@contracts";
import { recipientDetails } from "@contracts/delivery";
import type { Actor } from "@contracts/documents";
import { orderDetail, orderHistory, orderList, orderQuery, orderShipments } from "@contracts/order-list";
import { historyQuery } from "@contracts/pagination";
import { Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { traceHeaders } from "@observability";
import { OrdersService } from "@order/services/orders.service";

@Controller("v1/orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get()
  @ApiOkResponse({ schema: responseSchema(orderList) })
  list(@CurrentUser("merchant") who: Identity, @Filters(orderQuery) query: Input<typeof orderQuery>) {
    return this.orders.list(who.merchant, query);
  }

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
  @ApiOkResponse({ schema: responseSchema(orderDetail) })
  order(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.orders.forUser(who, value);
  }

  @Get(":id/delivery")
  @ApiOkResponse({ schema: responseSchema(recipientDetails) })
  delivery(@CurrentUser("merchant") who: Identity, @Param("id", IdPipe) value: string) {
    return this.orders.delivery(who.merchant, value);
  }

  @Get(":id/shipments")
  @ApiOkResponse({ schema: responseSchema(orderShipments) })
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

@Controller("v1/customers")
export class CustomerOrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get(":id/orders")
  @ApiOkResponse({ schema: responseSchema(orderHistory) })
  history(
    @CurrentUser("merchant") who: Identity,
    @Param("id", IdPipe) value: string,
    @Filters(historyQuery) query: Input<typeof historyQuery>,
  ) {
    return this.orders.customerHistory(who.merchant, value, query.limit, query.cursor);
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
