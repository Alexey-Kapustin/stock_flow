import { CurrentUser, IdempotencyKey, type Identity, InternalActor } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { putaway, receipt } from "@contracts";
import type { Actor } from "@contracts/documents";
import { returnedStock } from "@contracts/network";
import { Controller, Param, Post } from "@nestjs/common";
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
