import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { returnDocument, returnList, returnQuery } from "@contracts/document-lists";
import { inspection, returnRequest } from "@contracts/network";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { ReturnsService } from "@returns/services/returns.service";

@Controller("v1/returns")
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}
  @Get()
  @ApiOkResponse({ schema: responseSchema(returnList) })
  list(
    @CurrentUser("merchant", "receiver", "supervisor") who: Identity,
    @Filters(returnQuery) query: Input<typeof returnQuery>,
  ) {
    return this.returns.list(who, query);
  }
  @Get(":id")
  @ApiOkResponse({ schema: responseSchema(returnDocument) })
  get(@CurrentUser("merchant", "receiver", "supervisor") who: Identity, @Param("id", IdPipe) id: string) {
    return this.returns.get(who, id);
  }
  @Post()
  @Command(returnRequest)
  create(
    @CurrentUser("merchant") who: Identity,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof returnRequest>,
  ) {
    return this.returns.create(who, key, body);
  }
  @Post(":id/inspection")
  @Command(inspection)
  inspect(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof inspection>,
  ) {
    return this.returns.inspect(who, key, value, body.decision);
  }
}
