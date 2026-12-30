import { CurrentUser, IdempotencyKey, type Identity } from "@configuration/auth";
import { Command, CommandBody, IdPipe, type Input } from "@configuration/validation";
import { pack } from "@contracts";
import { Controller, Param, Post } from "@nestjs/common";
import { PackingService } from "@packing/services/packing.service";
import { z } from "zod";

const request = pack.extend({ measuredWeight: z.number().int().positive().optional() });

@Controller("v1/shipments")
export class PackingController {
  constructor(private readonly packing: PackingService) {}
  @Post(":id/pack")
  @Command(request)
  pack(
    @CurrentUser("packer", "supervisor") who: Identity,
    @Param("id", IdPipe) value: string,
    @IdempotencyKey() key: string,
    @CommandBody() body: Input<typeof request>,
  ) {
    return this.packing.pack(who, value, key, body.station, body.measuredWeight);
  }
}
