import { Controller, Inject, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { internalAuth, parse } from "../../../packages/configuration/http";
import { allocationRequest } from "../../../packages/contracts";

import { AllocationService } from "../services/planner.service";
@Controller("internal/plans")
export class PlansController {
  constructor(@Inject(AllocationService) private readonly planner: AllocationService) {}
  @Post()
  create(@Req() req: FastifyRequest) {
    return this.planner.plan(internalAuth(req).merchant, parse(allocationRequest, req.body));
  }
}
