import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Filters } from "@configuration/lists";
import { Command, CommandBody, IdPipe, type Input, responseSchema } from "@configuration/validation";
import { putaway, receipt } from "@contracts";
import { receiptDetail, receiptList, receiptQuery } from "@contracts/document-lists";
import type { Actor } from "@contracts/documents";
import { returnedStock } from "@contracts/network";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import { ReceivingService } from "@receiving/services/receiving.service";

@Controller()
export class ReceiptsController {
  constructor(private readonly receiving: ReceivingService) {}
  @Post("internal/returns")
  returned(
    @InternalActor() who: Actor,
    @IdempotencyKey() key: string,
    @CommandBody(returnedStock) body: Input<typeof returnedStock>,
  ) {
    return this.receiving.returned(who, key, body);
  }
  @Get("v1/receipts")
  @ApiOkResponse({ schema: responseSchema(receiptList) })
  list(@CurrentUser("receiver", "supervisor") who: Identity, @Filters(receiptQuery) query: Input<typeof receiptQuery>) {
    return this.receiving.list(who, query);
  }
  @Get("v1/receipts/:id")
  @ApiOkResponse({ schema: responseSchema(receiptDetail) })
  get(@CurrentUser("receiver", "supervisor") who: Identity, @Param("id", IdPipe) id: string) {
    return this.receiving.get(who, id);
  }
  @Post("v1/receipts")
  @Command(receipt)
  receive(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof receipt>,
  ) {
    return this.receiving.receive(who, key, body);
  }

  @Post("v1/receipts/:id/putaway")
  @Command(putaway)
  putaway(
    @CurrentUser("receiver", "supervisor") who: Identity,
    @Param("id", IdPipe) receiptId: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof putaway>,
  ) {
    return this.receiving.putaway(who, key, receiptId, body);
  }
}
