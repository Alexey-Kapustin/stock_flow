import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { dispatch } from "@contracts";
import type { Actor } from "@contracts/documents";
import { tracking } from "@contracts/network";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ShippingService } from "@shipping/services/shipping.service";

@Controller()
export class ShipmentsController {
  constructor(private readonly shipping: ShippingService) {}
  @Get("internal/shipments/:id")
  internal(@InternalActor() who: Actor, @Param("id", IdPipe) value: string) {
    return this.shipping.get(who, value);
  }
  @Get("v1/shipments/:id")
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
