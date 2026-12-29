import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { arrival, transfer } from "@contracts/network";
import { Controller, Param, Post } from "@nestjs/common";
import { TransfersService } from "@warehouse/services/transfers.service";

@Controller("v1/transfers")
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}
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
