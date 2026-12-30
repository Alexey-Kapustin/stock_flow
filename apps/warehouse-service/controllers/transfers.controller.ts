import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { transferList, transferQuery, transferRow } from "@contracts/document-lists";
import { arrival, transfer } from "@contracts/network";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { TransfersService } from "@warehouse/services/transfers.service";

@Controller("v1/transfers")
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}
  @Get()
  @ApiOkResponse({ schema: responseSchema(transferList) })
  list(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @Filters(transferQuery) query: Input<typeof transferQuery>,
  ) {
    return this.transfers.list(who, query);
  }
  @Get(":id")
  @ApiOkResponse({ schema: responseSchema(transferRow) })
  get(@CurrentUser("receiver", "supervisor") who: Identity, @Param("id", IdPipe) id: string) {
    return this.transfers.get(who, id);
  }
  @Post()
  @Command(transfer)
  send(
    @CurrentUser("supervisor") who: Identity,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof transfer>,
  ) {
    return this.transfers.send(who, key, body);
  }
  @Post(":id/receive")
  @Command(arrival)
  receive(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof arrival>,
  ) {
    return this.transfers.receive(who, key, value, body.quantity);
  }
}
