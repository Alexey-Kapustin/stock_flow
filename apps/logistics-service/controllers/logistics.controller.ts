import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, CommandBody, type Input, parse, responseSchema } from "@configuration/validation";
import { id } from "@contracts";
import { city, optionsRequest, optionsResult, pickupPoint, pointType } from "@contracts/delivery";
import type { Actor } from "@contracts/documents";
import { LogisticsService } from "@logistics/services/logistics.service";
import { Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { ApiOkResponse, ApiQuery } from "@nestjs/swagger";

@Controller()
export class LogisticsController {
  constructor(private readonly logistics: LogisticsService) {}
  @Get("v1/logistics/cities")
  @ApiOkResponse({ schema: responseSchema(city.array()) })
  cities(@CurrentUser("merchant") _who: Identity) {
    return this.logistics.cities();
  }
  @Get("v1/logistics/pickup-points")
  @ApiQuery({ name: "cityId", required: false, type: String })
  @ApiQuery({ name: "type", required: false, enum: pointType.options })
  @ApiOkResponse({ schema: responseSchema(pickupPoint.array()) })
  points(@CurrentUser("merchant") _who: Identity, @Query("cityId") cityId?: string, @Query("type") type?: string) {
    return this.logistics.points(parse(id.optional(), cityId), parse(pointType.optional(), type));
  }
  @Post("v1/logistics/options")
  @HttpCode(200)
  @Command(optionsRequest)
  @ApiOkResponse({ schema: responseSchema(optionsResult) })
  options(
    @CurrentUser("merchant") who: Identity,
    @IdempotencyKey() key: string,
    @CommandBody() request: Input<typeof optionsRequest>,
  ) {
    return this.logistics.preview(who.merchant, key, request);
  }
  @Post("internal/logistics/options")
  @HttpCode(200)
  internal(@InternalActor() who: Actor, @CommandBody(optionsRequest) request: Input<typeof optionsRequest>) {
    return this.logistics.options(who.merchant, request);
  }
}
