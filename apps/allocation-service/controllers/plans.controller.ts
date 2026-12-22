import { AllocationService } from "@allocation/services/planner.service";
import { internalAuth, parse } from "@configuration/http";
import { allocationRequest } from "@contracts";
import { Controller, Inject, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

@Controller("internal/plans")
export class PlansController {
  constructor(@Inject(AllocationService) private readonly planner: AllocationService) {}
  @Post()
  create(@Req() req: FastifyRequest) {
    return this.planner.plan(internalAuth(req).merchant, parse(allocationRequest, req.body));
  }
}
