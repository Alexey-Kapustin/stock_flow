import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { inspection, returnRequest } from "@contracts/network";
import { Controller, Param, Post } from "@nestjs/common";
import { ReturnsService } from "@returns/services/returns.service";

@Controller("v1/returns")
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}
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
