import { Controller, Get, Inject, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { auth } from "../../../packages/configuration/http";
import { IdentityService } from "../services/identity.service";

@Controller("v1/me")
export class IdentityController {
  constructor(@Inject(IdentityService) private readonly service: IdentityService) {}
  @Get()
  profile(@Req() req: FastifyRequest) {
    return this.service.profile(auth(req));
  }
}
