import { AllocationService } from "@allocation/services/planner.service";
import { InternalActor } from "@configuration/auth";
import { CommandBody, type Input } from "@configuration/validation";
import { allocationRequest } from "@contracts";
import type { Actor } from "@contracts/documents";
import { Controller, Post } from "@nestjs/common";

@Controller("internal/plans")
export class PlansController {
  constructor(private readonly planner: AllocationService) {}
  @Post()
  create(@InternalActor() who: Actor, @CommandBody(allocationRequest) body: Input<typeof allocationRequest>) {
    return this.planner.plan(who.merchant, body);
  }
}
