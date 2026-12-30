import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { dispatch } from "@contracts";
import { shipmentList, shipmentQuery } from "@contracts/document-lists";
import type { Actor } from "@contracts/documents";
import { tracking } from "@contracts/network";
import { shipmentResult } from "@contracts/responses";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { ShippingService } from "@shipping/services/shipping.service";

@Controller()
export class ShipmentsController {
  constructor(private readonly shipping: ShippingService) {}
  @Get("internal/shipments/:id")
  internal(@InternalActor() who: Actor, @Param("id", IdPipe) value: string) {
    return this.shipping.get(who, value);
  }
  @Get("v1/shipments")
  @ApiOkResponse({
    schema: responseSchema(shipmentList),
    description: "Только фактические отгрузки. До отгрузки используйте задания и части заказа.",
  })
  list(
    @CurrentUser("merchant", "packer", "supervisor") who: Identity,
    @Filters(shipmentQuery) query: Input<typeof shipmentQuery>,
  ) {
    return this.shipping.list(who, query);
  }

  @Get("v1/shipments/:id")
  @ApiOkResponse({ schema: responseSchema(shipmentResult) })
  get(@CurrentUser() who: Identity, @Param("id", IdPipe) value: string) {
    return this.shipping.get(who, value);
  }
  @Post("v1/shipments/:id/dispatch")
  @Command(dispatch)
  dispatch(
    @CurrentUser("packer", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
  ) {
    return this.shipping.dispatch(who, value, key);
  }
  @Post("v1/shipments/:id/tracking")
  @Command(tracking)
  track(
    @CurrentUser("supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof tracking>,
  ) {
    return this.shipping.track(who, value, key, body);
  }
}
